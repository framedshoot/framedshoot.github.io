// Which hour the world is in, in one place.
//
// The city light paints the sky from this rule; every page says the same hour in
// words from the same function, so a page can never tell you it is daytime while
// the city is dark. Blue 20:00-06:00, late 17:00-20:00, day otherwise.
export function dayMode(d) {
  var h = (d || new Date()).getHours();
  return (h >= 20 || h < 6) ? 'blue' : (h >= 17 ? 'late' : 'day');
}
export function dayWord(mode) {
  return mode === 'blue' ? 'night' : (mode === 'late' ? 'sunset' : 'daylight');
}
// writes the word into an element and keeps it honest for as long as the page is
// open, so a tab left on the desk does not say "daylight" at midnight
export function paintDaypart(el) {
  if (!el) return null;
  function tick() { el.textContent = dayWord(dayMode()); }
  tick();
  setInterval(tick, 60000);
  return el;
}
