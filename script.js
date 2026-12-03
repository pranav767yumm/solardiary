(function(){
  var btn=document.querySelector('.menu-btn'), menu=document.getElementById('menu');
  btn.addEventListener('click',function(){var open=menu.classList.toggle('open');btn.setAttribute('aria-expanded',open);btn.setAttribute('aria-label',open?'Close menu':'Open menu');});
  menu.addEventListener('click',function(e){if(e.target.tagName==='A'){menu.classList.remove('open');btn.setAttribute('aria-expanded','false');}});
  document.getElementById('yr').textContent=new Date().getFullYear();
  var f=document.getElementById('enquiry'), out=document.getElementById('form-msg');

  /* ---- ONE backend for the whole site (same URL + TOKEN as store.js; enquiries land in the "Leads" tab) ---- */
  var ENDPOINT='https://script.google.com/macros/s/AKfycbzA2PERpetCIUSZ1_o_jMpel-BKlHj_3ih-gt_QkI6oz93bABSAEqftGh6J3BCHhhX2PA/exec';
  var TOKEN='SD-j39JOwYI3AsUl4jdPqFto-46';           /* same value as CONFIG.TOKEN in Code.gs */
  var loadedAt=Date.now(), sending=false, lastSent=0;

  /* hidden spam trap (real people never see or fill it) */
  var hp=document.createElement('input');
  hp.type='text'; hp.name='website'; hp.tabIndex=-1; hp.autocomplete='off';
  hp.setAttribute('aria-hidden','true');
  hp.style.cssText='position:absolute;left:-9999px;top:auto;width:1px;height:1px;opacity:0';
  f.appendChild(hp);

  /* input limits + honest privacy note */
  var el=f.elements; el['name'].maxLength=100; el['contact'].maxLength=120; el['msg'].maxLength=1000;
  var note=f.querySelector('.form-note');
  if(note) note.textContent='We use your details only to reply to you about Solar Diary. By sending, you agree to be contacted.';

  /* ---- Pincode: type it, or fetch it from your location ---- */
  var pin=el['pincode'], dist=el['district'], st=el['state'];
  var pmsg=document.getElementById('pin-msg'), locBtn=document.getElementById('pin-locate');
  function pinMsg(t){pmsg.textContent=t||'';}
  function validPin(p){return /^[1-9][0-9]{5}$/.test(p);}
  function lookupPin(p){            /* India Post: shows area + fills district/state */
    dist.value=''; st.value='';
    fetch('https://api.postalpincode.in/pincode/'+p).then(function(r){return r.json();}).then(function(j){
      if(pin.value!==p) return;     /* user changed it meanwhile */
      var o=j&&j[0]&&j[0].Status==='Success'&&j[0].PostOffice&&j[0].PostOffice[0];
      if(o){dist.value=o.District||''; st.value=o.State||''; pinMsg('\u2713 '+(o.District||'')+', '+(o.State||''));}
      else pinMsg('We could not find this pincode. Please check it.');
    }).catch(function(){ if(pin.value===p) pinMsg(''); });
  }
  pin.addEventListener('input',function(){
    pin.value=pin.value.replace(/\D/g,'').slice(0,6);
    dist.value=''; st.value=''; pinMsg('');
    if(pin.value.length===6) lookupPin(pin.value);
  });
  function postcodeFrom(v){var c=String(v||'').replace(/\D/g,''); return validPin(c)?c:'';}
  function reversePin(la,lo){       /* two free reverse-geocoders, second is a fallback */
    return fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat='+la+'&lon='+lo)
      .then(function(r){return r.json();})
      .then(function(j){return postcodeFrom(j&&j.address&&j.address.postcode);})
      .catch(function(){return '';})
      .then(function(c){
        if(c) return c;
        return fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=en&latitude='+la+'&longitude='+lo)
          .then(function(r){return r.json();})
          .then(function(j){return postcodeFrom(j&&j.postcode);})
          .catch(function(){return '';});
      });
  }
  locBtn.addEventListener('click',function(){
    if(!navigator.geolocation){pinMsg('Location is not available on this device. Please type your pincode.');return;}
    locBtn.disabled=true; pinMsg('Finding your location\u2026');
    navigator.geolocation.getCurrentPosition(function(pos){
      reversePin(pos.coords.latitude,pos.coords.longitude).then(function(c){
        if(c){pin.value=c; pinMsg(''); lookupPin(c);}
        else pinMsg('Could not detect your pincode. Please type it.');
        locBtn.disabled=false;
      });
    },function(err){
      pinMsg(err&&err.code===1?'Location permission was denied. Please type your pincode.':'Could not get your location. Please type your pincode.');
      locBtn.disabled=false;
    },{enableHighAccuracy:false,timeout:10000,maximumAge:300000});
  });

  function mailFallback(d){
    var body='Name: '+d.get('name')+'\nContact: '+d.get('contact')+'\nI am a: '+d.get('role')+'\nPincode: '+d.get('pincode')+'\nLanguage: '+d.get('lang')+'\n\n'+d.get('msg');
    window.location.href='mailto:solardiaryofficial@gmail.com?subject='+encodeURIComponent('www.solardiary.in enquiry \u2013 '+d.get('role'))+'&body='+encodeURIComponent(body);
  }

  f.addEventListener('submit',function(e){
    e.preventDefault();
    if(sending) return;
    var d=new FormData(f);
    var name=(d.get('name')||'').trim(), contact=(d.get('contact')||'').trim();
    var digits=contact.replace(/\D/g,'');
    var okEmail=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact);
    var okPhone=/^[+\d\s\-()]+$/.test(contact)&&digits.length>=10&&digits.length<=13;
    if(name.length<2){out.textContent='Please add your name.';return;}
    if(!okEmail&&!okPhone){out.textContent='Please add a valid 10-digit phone number or an email address.';return;}
    var pc=(d.get('pincode')||'').trim();
    if(pc&&!validPin(pc)){out.textContent='Please enter a valid 6-digit pincode, or leave it blank.';return;}
    if(Date.now()-lastSent<30000){out.textContent='Please wait a few seconds before sending again.';return;}

    var btn=f.querySelector('button[type=submit]');
    sending=true; btn.disabled=true; out.textContent='Sending\u2026';
    var payload=new URLSearchParams();
    d.forEach(function(v,k){payload.append(k,v);});
    payload.append('action','lead');
    payload.append('token',TOKEN);
    payload.append('elapsed',String(Date.now()-loadedAt));
    payload.append('page',location.href);

    /* simple POST (no custom headers) so the browser needs no pre-flight, and we can read the real result */
    fetch(ENDPOINT,{method:'POST',body:payload})
      .then(function(r){return r.json();})
      .then(function(j){
        if(j&&j.status==='ok'){
          lastSent=Date.now(); f.reset(); pinMsg('');
          out.textContent=okEmail?'Thank you! We have received your enquiry. A confirmation email is on its way, and we will contact you soon.':'Thank you! We have received your enquiry and will contact you soon.';
        } else {
          out.textContent=(j&&j.message)||'Could not send your enquiry. Please try again.';
        }
      })
      .catch(function(){
        out.textContent='Could not send online. Your email app should open instead.';
        mailFallback(d);
      })
      .then(function(){sending=false;btn.disabled=false;});
  });
})();