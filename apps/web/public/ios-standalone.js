// A Home Screen web app reports standalone here; Android does not, so only iOS gets the floating bar.
if (navigator.standalone) {
  document.documentElement.dataset.iosStandalone = "";
}
