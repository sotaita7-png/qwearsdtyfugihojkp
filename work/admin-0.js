
  (function(){
    var $=function(id){return document.getElementById(id)};
    function read(key,fallback){try{return JSON.parse(localStorage.getItem(key)||"null")||fallback}catch(e){return fallback}}
    function rows(){return {prefs:read("orbit.preferences",{}),games:read("orbit.games.state",{}),movies:read("orbit.movies.state",{}),chat:read("orbit.ai.chat",[])}}
    function post(type,url){try{parent.postMessage({t:type,url:url},"*")}catch(e){}}
    function fmt(seconds){var d=Math.floor(seconds/86400),h=Math.floor(seconds%86400/3600),m=Math.floor(seconds%3600/60);return (d?d+"d ":"")+(h? h+"h ":"")+m+"m"}
    function render(){
      var s=rows(),favs=Array.isArray(s.games.zfav)?s.games.zfav:[],recent=Array.isArray(s.movies.mhist)?s.movies.mhist:[],chat=Array.isArray(s.chat)?s.chat:[];
      $("gameFavCount").textContent=favs.length;
      $("watchCount").textContent=recent.length;
      $("aiCount").textContent=chat.length;
      $("themeValue").textContent=(s.prefs.theme||"dark").replace(/^./,function(c){return c.toUpperCase()});
      $("searchValue").textContent="Search: "+(s.prefs.searchEngine||"google");
      $("keyState").textContent=sessionStorage.getItem("orbit.pollinations.key")?"Configured · hidden":"Not configured";
      $("historyState").textContent=s.prefs.assistantHistory?"On":"Off";
      var bytes=new Blob([JSON.stringify({prefs:s.prefs,games:s.games,movies:s.movies,chat:s.chat})]).size;
      $("storageValue").textContent=(bytes/1024).toFixed(1)+" KB in Orbit data";
      var wl=$("watchList");wl.textContent="";
      recent.slice(0,5).forEach(function(item){var row=document.createElement("div");row.className="adm-list-row";var left=document.createElement("div"),title=document.createElement("div"),sub=document.createElement("div");title.className="adm-list-title";title.textContent=item.title||"Untitled";sub.className="adm-list-sub";sub.textContent=[item.kind||"",item.s?"Season "+item.s:"",item.e?"Episode "+item.e:""].filter(Boolean).join(" · ")||"Saved";left.append(title,sub);row.append(left);wl.append(row)});
      if(!recent.length)wl.innerHTML='<div class="adm-empty">No watch history saved.</div>';
      var fl=$("favoriteList");fl.textContent="";
      favs.slice(0,8).forEach(function(id){var row=document.createElement("div");row.className="adm-list-row";row.textContent="Game ID "+id;fl.append(row)});
      if(!favs.length)fl.innerHTML='<div class="adm-empty">No game favorites saved.</div>';
      document.documentElement.dataset.theme=s.prefs.theme==="light"?"light":"dark";
    }
    async function health(){
      $("serverState").textContent="Checking server…";$("serverDot").classList.remove("bad");$("healthError").textContent="";
      try{var r=await fetch("/api/health",{cache:"no-store"});if(!r.ok)throw new Error("HTTP "+r.status);var j=await r.json();$("serverState").textContent="Online";$("serviceValue").textContent=j.service||"Orbit";$("uptimeValue").textContent=fmt(j.uptimeSeconds||0);$("nodeValue").textContent=j.node||"—";$("checkedValue").textContent=new Date(j.time||Date.now()).toLocaleTimeString()}
      catch(e){$("serverState").textContent="Offline";$("serverDot").classList.add("bad");$("healthError").textContent="Could not reach the local server health endpoint.";$("serviceValue").textContent="Unavailable";$("uptimeValue").textContent="—";$("nodeValue").textContent="—";$("checkedValue").textContent=new Date().toLocaleTimeString()}
    }
    function setStatus(message){$("actionStatus").textContent=message;setTimeout(function(){$("actionStatus").textContent=""},3500)}
    $("admHome").onclick=function(e){e.preventDefault();if(parent!==window)post("orbit:home");else location.href="/"};
    $("admSettings").onclick=function(){post("orbit:settings")};
    $("admRefresh").onclick=function(){render();health()};
    $("openGames").onclick=function(){post("orbit:proxy",location.origin+"/games.html")};
    $("openMovies").onclick=function(){post("orbit:proxy",location.origin+"/movies.html")};
    $("clearWatch").onclick=function(){if(!confirm("Clear all saved movie and TV watch history?"))return;var s=read("orbit.movies.state",{});s.mhist=[];localStorage.setItem("orbit.movies.state",JSON.stringify(s));render();setStatus("Watch history cleared")};
    $("clearFavorites").onclick=function(){if(!confirm("Clear all saved game favorites?"))return;var s=read("orbit.games.state",{});s.zfav=[];localStorage.setItem("orbit.games.state",JSON.stringify(s));render();setStatus("Game favorites cleared")};
    $("forgetKey").onclick=function(){sessionStorage.removeItem("orbit.pollinations.key");render();setStatus("AI key removed from this tab")};
    $("exportData").onclick=function(){var s=rows();var blob=new Blob([JSON.stringify({preferences:s.prefs,games:s.games,movies:s.movies,chat:s.chat},null,2)],{type:"application/json"});var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download="orbit-admin-export.json";a.click();setTimeout(function(){URL.revokeObjectURL(a.href)},1000);setStatus("Export downloaded; AI key was excluded")};
    $("clearAll").onclick=function(){if(!confirm("Permanently clear Orbit preferences, chat, game lists, watch history, saved last page, and this tab’s AI key?"))return;["orbit.preferences","orbit.ai.chat","orbit.games.state","orbit.movies.state"].forEach(function(k){localStorage.removeItem(k)});["orbit.lastUrl","orbit.pollinations.key"].forEach(function(k){sessionStorage.removeItem(k)});render();setStatus("Orbit data cleared")};
    $("changePassword").onclick=function(){$("passwordDialog").showModal();$("currentAdminPassword").focus()};
    $("cancelPassword").onclick=function(){$("passwordDialog").close()};
    $("passwordForm").addEventListener("submit",async function(e){e.preventDefault();var current=$("currentAdminPassword").value,next=$("newAdminPassword").value,confirmNext=$("confirmAdminPassword").value,msg=$("passwordMessage");msg.textContent="";if(next.length<12){msg.textContent="Use at least 12 characters for the new password.";return}if(next!==confirmNext){msg.textContent="The new passwords do not match.";return}try{var r=await fetch("/api/admin/password",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({currentPassword:current,newPassword:next})});var data=await r.json().catch(function(){return {}});if(!r.ok)throw new Error(data.error||"Could not change the password.");$("passwordDialog").close();$("passwordForm").reset();setStatus("Password changed. Other admin sessions were signed out.")}catch(error){msg.textContent=error.message}});
    $("adminLogout").onclick=async function(){try{await fetch("/api/admin/logout",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})}finally{location.replace("/admin-login.html")}};
    async function authorize(){try{var r=await fetch("/api/admin/session",{cache:"no-store"});var state=await r.json();if(!state.authenticated){location.replace("/admin-login.html");return false}return true}catch(e){location.replace("/admin-login.html");return false}}
    authorize().then(function(ok){if(ok){render();health();setInterval(function(){authorize()},60000)}});
    window.addEventListener("pageshow",function(){authorize()});
  })();
  