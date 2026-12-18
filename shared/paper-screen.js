// Shared by the controller and the private, unsaved price calculator.
// All inputs are integer cents. Illustrative costs never populate a trial.
'use strict';
const PaperScreen = (() => {
  const categories = Object.freeze({
    general: ['Other', 'Match model, variant, condition and included parts.'],
    games: ['Video games', 'Match platform, region, edition, seal and physical format.'],
    building: ['Building sets', 'Match set number, seal and box condition. Exclude partial sets and check dimensional postage.'],
    cards: ['Trading cards', 'Match product code, language, print and seal. Exclude special editions and check authenticity.'],
    accessories: ['Electronics accessories', 'Match part number and compatibility. Check condition, authenticity and return exposure.']
  });
  const cents = n => Number.isSafeInteger(n) && n >= 0 && n <= 999999999;
  const rate = (value,bps) => Math.floor((value*bps+5000)/10000);
  function screen({sold,ask,fees,shipping,returns,overhead=250,taxBps=800}) {
    if (!cents(sold) || !sold || ![ask,fees,shipping,returns].every(x=>x==null||cents(x)) ||
        !cents(overhead) || !cents(taxBps) || taxBps>10000) return null;
    const assumed = Object.entries({fees,shipping,returns}).filter(([,v])=>v==null).map(([k])=>k);
    fees ??= rate(sold+rate(sold,800),1360)+40;
    shipping ??= 979;
    returns ??= rate(sold,500);
    const expenses = fees+shipping+returns+overhead;
    const total = price => price+rate(price,taxBps)+expenses;
    // Margin >= 20% and ROI >= 25% both require total cost <= 4/5 of sale.
    // Search in cents so tax rounding at the boundary is identical to net.
    const budget = Math.floor(4*sold/5);
    let low = -1, high = budget+1;
    while (high-low>1) {
      const mid = Math.floor((high+low)/2);
      if (total(mid)<=budget) low=mid;
      else high=mid;
    }
    return { maxBuy:low<0?null:low, net:ask==null?null:sold-total(ask),
      meets:ask==null?null:ask<=low, fees, shipping, returns, overhead, taxBps, assumed };
  }
  return {screen,categories};
})();
if (typeof module !== 'undefined' && module.exports) module.exports=PaperScreen;
