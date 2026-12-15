export const THEME_STORAGE_KEY = "reposentinel-theme";

/** Runs in <head> so a saved theme applies before the first paint. */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="dark"||t==="system")document.documentElement.setAttribute("data-theme",t)}catch(e){}})()`;
