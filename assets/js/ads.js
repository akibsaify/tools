/*
 * Ads for the whole site, switched on from this one line.
 *
 * In AdSense, open Ads > By ad unit > Display ads, create a unit, and copy the number
 * after data-ad-slot in the code it gives you. Paste it between the quotes below.
 * While it is empty, no ad box is drawn, so visitors do not see blank gaps.
 */
var AD_UNIT = '';

(function () {
  if (!/^\d{6,}$/.test(AD_UNIT) || location.hostname !== 'tools.akibsaify.in') return;
  document.querySelectorAll('.ad-slot').forEach(function (box) {
    var ad = document.createElement('ins');
    ad.className = 'adsbygoogle';
    ad.style.display = 'block';
    ad.setAttribute('data-ad-client', 'ca-pub-6478161332276600');
    ad.setAttribute('data-ad-slot', AD_UNIT);
    ad.setAttribute('data-ad-format', 'auto');
    ad.setAttribute('data-full-width-responsive', 'true');
    box.appendChild(ad);
    (window.adsbygoogle = window.adsbygoogle || []).push({});
  });
})();
