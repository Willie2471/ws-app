// Safety tip of the day, shared by the Home screen and the app. Monday to Saturday only: we don't work Sundays,
// and we're off on Thanksgiving and Christmas.
// One tip per day, the same for everyone, rotating through the list. Days follow Eastern time.
const TIPS = [
  ['Pre-Op Walk: Check for loose bolts, damaged belts, and tire pressure before loading the trailer.'],
  ['Debris Sweep: Walk the site first. Pick up rocks, wire, and trash that could become projectiles.'],
  ['Safety Interlocks: Test the operator-presence switches (seat/handle). If the engine doesn’t kill when you let go, red-tag the machine.'],
  ['Stay Hydrated: Drink water all shift. Don’t wait until you’re thirsty.'],
  ['Fluid Check: Check oil, fuel, and hydraulic levels on every machine before it leaves the shop.'],
  ['The 8oz Rule: Drink one cup (8 oz) of water every 20 minutes while working in the heat.', 'hot'],
  ['Electrolyte Balance: On shifts longer than 2 hours, replace every 4th cup of water with a sports drink to replace the salt lost through sweat.', 'hot'],
  ['Buddy System: Watch your partner for the “Umbles”: stumbling, mumbling, or grumbling. These are early signs of heat exhaustion.', 'hot'],
  ['Acclimatization: If you’re new or back from a week off, work at 50% intensity on day one. It takes 7–14 days to adapt to high heat.', 'hot'],
  ['Snag Hazards: Avoid loose clothing or jewelry. Keep shirts tucked in so nothing gets pulled into rotating shafts or belts.'],
  ['Fuel Check: Never refuel a hot engine. Let equipment cool for 5 minutes so fuel vapors don’t ignite on the muffler.'],
  ['No Pinhole Checks: Never use your hands to check for hydraulic leaks. High-pressure fluid can penetrate skin; use a piece of cardboard.'],
  ['Eye Protection: Safety glasses are mandatory. Debris can be thrown from mower decks at over 200 mph.'],
  ['Hearing Health: If you have to shout to be heard from 3 feet away, the noise is damaging. Wear NRR-rated earplugs or muffs.'],
  ['Footwear: Wear steel-toed, non-slip boots. Sneakers or sandals offer no protection against blade contact or heavy equipment.'],
  ['The 50-Foot Rule: Keep a 50-foot buffer between running equipment and bystanders. If someone walks in, shut down.'],
  ['Slope Strategy: Push mower — walk across slopes so you don’t slip into the blades. Riding mower — drive up and down to prevent rollovers.'],
  ['New Surroundings: Look around at every stop. Things may have changed at the property since our last visit.'],
  ['Chemicals: Wear gloves and eye protection when handling or mixing, and read the label every time.'],
  ['Trimmer & Blower Debris: Watch for people, pets, cars, and windows. Thrown debris can travel up to 200 feet.'],
  ['Trailer Check: Safety chains crossed, hitch pinned, lights working, and load strapped down before you pull out.'],
  ['Lightning: If you hear thunder, stop and get inside or into a vehicle. Wait 30 minutes after the last rumble.', 'warm'],
  ['Heat Warning Signs: Dizziness, nausea, headache, or stopping sweating means stop, get in the shade, and tell someone right away.', 'hot'],
  ['Blade Safety: Shut the engine off and disconnect the spark plug wire before clearing a clog or touching a blade.'],
  ['Lifting: Bend your knees, keep the load close, and ask for help with heavy items like bags, pavers, and equipment.'],
  ['Stay Visible: Park where drivers can see you, and keep your head up around traffic at curbs and driveways.'],
  ['Know Your Spot: Look for sprinkler heads, drains, wires, and hidden objects before mowing or trimming a new area.'],
  ['Sun Protection: Wear sunscreen, a hat, and a long-sleeve work shirt. Reapply sunscreen every 2 hours.'],
  ['Insects & Snakes: Watch where you put hands and feet near mulch beds, brush piles, and tall grass. Check for fire ant mounds.', 'warm'],
  ['Loading Ramps: Use ramps rated for the weight, load at a slow steady speed, and never stand behind a machine on a ramp.'],
  // Seasonal (Titusville, FL): hot = Apr-Oct, warm = Mar-Nov, cool = Nov-Mar, storm = Jun-Nov, dry = Nov-May, holiday = Nov 20 - Jan 6. No season = all year.
  ['Cold Mornings: Dress in layers you can shed as it warms up. Damp cotton against your skin makes you colder, so wear a dry base layer.', 'cool'],
  ['Wet Grass Slips: Dew and frost make grass, ramps, and steps slick. Take shorter steps, wear boots with good tread, and go slow on slopes.', 'cool'],
  ['Frosty Turf: Don’t walk or mow on frosted grass. It damages the lawn, and it’s slippery. Wait until it thaws.', 'cool'],
  ['Short Days: It gets dark early. Wear your high-visibility vest, plan the route so you finish in daylight, and keep a flashlight on the truck.', 'cool'],
  ['Cold Hands: Cold fingers lose grip and control. Wear gloves, take a warm-up break, and don’t run equipment with numb hands.', 'cool'],
  ['Morning Fog: Slow down, use low beams, and leave extra space between you and the next vehicle when driving between stops.', 'cool'],
  ['Holiday Decorations: Look for lights, cords, inflatables, and yard stakes in beds and lawns before you mow, trim, or blow.', 'holiday'],
  ['Holiday Traffic: More cars and distracted drivers around. Park out of the way, wear your vest, and look twice at driveways.', 'holiday'],
  ['Dry Season Fire Risk: Dry grass and pine straw burn easily. Don’t park a hot engine or muffler over them, and keep a fire extinguisher on the truck.', 'dry'],
  ['Storm Prep: Hurricane season runs through Nov 30. Check the forecast, and keep trailers and loose equipment secured at the shop.', 'storm'],
  ['After a Storm: Treat every downed line as live and stay at least 35 feet away. Watch for broken limbs hanging over your work area.', 'storm'],
];


// Thanksgiving is the fourth Thursday of November, which always falls on the 22nd to the 28th.
function dayOff(d) {
  const m = d.getMonth() + 1, day = d.getDate();
  if (d.getDay() === 0) return true;                                  // Sunday
  if (m === 11 && d.getDay() === 4 && day >= 22 && day <= 28) return true;
  return m === 12 && day === 25;
}

export function todaysTip(now = new Date()) {
  const d = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  if (dayOff(d)) return null;
  const ymd = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const dayNo = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  const mo = d.getMonth() + 1, SEASON = { hot: mo >= 4 && mo <= 10, warm: mo >= 3 && mo <= 11, cool: mo >= 11 || mo <= 3, storm: mo >= 6 && mo <= 11, dry: mo >= 11 || mo <= 5, holiday: (mo === 11 && d.getDate() >= 20) || mo === 12 || (mo === 1 && d.getDate() <= 6) };
  const list = TIPS.filter(t => !t[1] || SEASON[t[1]]).map(t => t[0]);   // only tips that fit this time of year
  return { key: "tip-" + ymd, text: list[dayNo % list.length] };
}
