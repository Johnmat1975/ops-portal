// A summary line that starts with MSP_HINT is a setup prompt for the MSP, not a finding: the app shows it on screen and
// leaves it out of every client report (MSP review, 17 Nov 2026). The renderer's summaryCard reads the same marker.
const MSP_HINT = '\u0001msp:';
const names = (list, n = 4) => list.length ? `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}` : '';
module.exports = { MSP_HINT, names };
