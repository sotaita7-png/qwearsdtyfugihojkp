
  (function(){
    var $=function(id){return document.getElementById(id)};
    $("returnOrbit").addEventListener("click",function(e){e.preventDefault();if(parent!==window)parent.postMessage({t:"orbit:home"},"*");else location.href="/"});
    var setup=false;
    var form=$("gateForm"), pass=$("password"), confirm=$("confirmPassword"), message=$("gateMessage"), submit=$("gateSubmit");
    function showError(text){message.textContent=text;message.className="gate-message error"}
    fetch("/api/admin/session",{cache:"no-store"}).then(function(r){if(!r.ok)throw new Error("Could not check admin status.");return r.json()}).then(function(state){
      if(state.authenticated){location.replace("/admin.html");return}
      setup=!state.configured;
      if(setup){$("gateTitle").textContent="Set admin password";$("gateCopy").textContent="Create the password that protects this dashboard. You only need to do this once.";$("passwordLabel").textContent="New password";pass.autocomplete="new-password";$("confirmWrap").hidden=false;submit.textContent="Create password"}
      pass.focus();
    }).catch(function(e){showError(e.message)});
    form.addEventListener("submit",async function(e){
      e.preventDefault();message.textContent="";message.className="gate-message";
      if(setup&&pass.value!==confirm.value){showError("The passwords do not match.");return}
      if(setup&&pass.value.length<12){showError("Use at least 12 characters.");return}
      submit.disabled=true;submit.textContent=setup?"Setting password…":"Checking password…";
      try{
        var response=await fetch(setup?"/api/admin/setup":"/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:pass.value})});
        var result=await response.json().catch(function(){return {}});
        if(!response.ok)throw new Error(result.error||"Could not sign in.");
        message.textContent="Password accepted. Opening dashboard…";message.className="gate-message ok";location.replace("/admin.html");
      }catch(error){showError(error.message);submit.disabled=false;submit.textContent=setup?"Create password":"Unlock dashboard";pass.select()}
    });
  })();
  