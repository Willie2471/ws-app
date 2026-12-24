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
  // Seasonal (Titusville, FL): spring/summer/fall/winter and wet (Jun-Sep) were added Dec 24 2026; hot = Apr-Oct, warm = Mar-Nov, cool = Nov-Mar, storm = Jun-Nov, dry = Nov-May, holiday = Nov 20 - Jan 6. No season = all year.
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
  // ---- Lawn and landscape set (written Dec 24 2026). Added seasons: spring Mar-May, summer Jun-Aug, fall Sep-Nov, winter Dec-Feb, wet Jun-Sep (rainy season). ----
  ['Hedge Trimmers: Keep both hands on the handles, trim away from your body, and never cut overhead with a trimmer or while standing on a ladder.'],
  ['Pole Saw & Palm Fronds: Stay out from under the cut. Dead fronds and limbs fall fast and heavy. Wear a hard hat and eye protection and keep others back.'],
  ['Ladders: Three points of contact, level ground, and never lean past your belt buckle. Move the ladder instead of reaching.'],
  ['Edger Blades: Edgers throw rocks and cut deep. Wear eye protection, keep your feet clear of the blade, and shut it off before you adjust it.'],
  ['Mower Blades: Never reach under a deck, even with the engine off. Disconnect the spark plug wire first and tip the mower with the air filter up.'],
  ['Riding Mower Rules: Seatbelt on if it has a ROPS, no passengers, and slow down on turns. Stay at least 10 feet from ponds, ditches, and drop-offs.'],
  ['Reverse Check: Look behind you before backing up a mower or truck. Never mow in reverse unless there is no other way, and then look first.'],
  ['Stand-On & Walk-Behind: Keep your footing on wet grass. If a stand-on mower tips or slides, step off. Don’t try to ride it out.'],
  ['Chemical Labels: Read the label every time for mixing, PPE, and re-entry. Wear gloves, eye protection, and long sleeves.'],
  ['Spray Drift: Don’t spray weed control or fertilizer in wind, or when rain is coming. Check the wind direction and keep spray off neighbors’ plants, pets, and cars.'],
  ['Mixing Safely: Add chemical to the tank and not the other way around. Mix in a ventilated spot, never in a closed truck or shed.'],
  ['Wash Up: Wash hands and face before eating, drinking, or smoking after handling chemicals. Wash work gloves and boots, and keep chemicals away from your lunch.'],
  ['Fertilizer Spreader: Keep granules off driveways and sidewalks, and sweep any back onto the lawn. Wear gloves and wash your hands when you finish.'],
  ['Spills: Stop, block it off, and tell the office right away. Cover a spill with absorbent and never wash it into a drain or the street.'],
  ['Chemical Storage: Keep chemicals in labeled original containers, upright and strapped down on the trailer, away from fuel and food.'],
  ['Irrigation Heads: Probe and look before you dig or trench. A broken head or line means a flooded yard. Shut the zone off and tell the office.'],
  ['Call Before You Dig: Planting a tree or setting posts? Call 811 first. Hitting a gas, power, or fiber line is dangerous and expensive.'],
  ['Shovels & Rakes: Keep the sharp edge pointed down, carry tools at your side, and never leave them lying in the grass where someone can step on them.'],
  ['Mulch & Soil Lifting: Use a wheelbarrow or a dolly for bags and pavers. Lift with your legs, and don’t twist while carrying.'],
  ['Wheelbarrow Control: Keep the load low and over the wheel, push instead of pull on slopes, and watch for holes where your feet will land.'],
  ['Stump Grinder: Stay clear of the wheel, keep others 25 feet back, and watch for rocks and buried wire. Wear eye, face, and hearing protection.'],
  ['Chainsaw Basics: Both hands, thumb wrapped, chain brake on when moving. Never cut above shoulder height. Wear chaps, eye, and hearing protection.'],
  ['Pressure Washer: The spray can cut skin. Never point it at a person, never hold a hose with your hand over the nozzle, and wear closed-toe boots.'],
  ['Gas Cans: Use an approved can, fill it on the ground and not in the truck bed, and keep it upright and strapped down when you drive.'],
  ['Battery Equipment: Take the battery out before you clear a jam or change a blade or line. Quiet equipment is still running equipment.'],
  ['Pets & Gates: Close gates behind you and look for dogs before you open one. Check where the dog is before you enter, and never leave a gate open.'],
  ['Customer Property: Walk the area for toys, hoses, pet bowls, and decorations before you mow or blow. Move them or mow around them.'],
  ['Windows & Cars: Mow and trim so debris is thrown away from windows, cars, and people. Blow toward open ground and not toward the house.'],
  ['Spring Growth: Fast-growing grass is wet and heavy. Slow down, empty bags and decks often, and don’t let clippings pile up near the engine.'],
  ['Spring Bugs: Wasps and bees start nesting in shrubs, eaves, and mailboxes. Look before you trim, and back away slowly if you hear buzzing.', 'spring'],
  ['Spring Allergies: Pollen is high. Wear safety glasses and a dust mask if you get symptoms, and carry your own allergy medicine if you have it.', 'spring'],
  ['Spring Mulch & Planting: Dust and bark are in the air. Wear eye protection and a dust mask when you blow or spread mulch.', 'spring'],
  ['Lovebug Season: Wipe the windshield and check your visibility before you drive. A coating of bugs can blind you in direct sun.', 'spring'],
  ['Rainy Season Storms: Afternoon thunderstorms build fast. Check the radar before lunch and plan to stop work and shelter when it gets close.', 'wet'],
  ['Standing Water: Wet yards hide holes, hoses, and fire ants. Don’t mow soaked turf. You’ll slip, rut the lawn, and stress the engine.', 'wet'],
  ['Mosquitoes: Use repellent and wear long sleeves when you work near ditches, ponds, and shady beds. Dump standing water out of buckets and tarps.', 'wet'],
  ['Wet Equipment: Don’t use electric or battery tools in standing water or heavy rain. Dry your hands and the cord, and keep plugs off the ground.', 'wet'],
  ['Summer Sun Schedule: Do the hardest work early and the shaded jobs at midday. Take your breaks in the shade or in the truck with the AC on.', 'summer'],
  ['Hot Truck: Never leave water, aerosol cans, or fuel in a closed truck in the sun. Park in the shade and open the door for a minute before you get in.', 'summer'],
  ['Hot Surfaces: Mufflers, blade guards, and metal trailer ramps burn skin. Let them cool and wear gloves when you handle them.', 'summer'],
  ['Cool Down: Wet a towel or hat and keep it on your neck. If you feel dizzy or sick, stop and tell someone right away.', 'summer'],
  ['Hurricane Cleanup: After a storm, watch for hidden debris, nails, sharp limbs, and wet ground. Wear gloves and boots and take your time.', 'fall'],
  ['Leaves & Debris: Leaves hide holes, sprinkler heads, and animals. Walk the area first, and keep the blower pointed away from people and cars.', 'fall'],
  ['Fall Daylight: Days get shorter. Plan your route so you finish in daylight, and keep your vest on at every stop.', 'fall'],
  ['Fall Fertilizer & Seed: Wear gloves and eye protection, and keep fertilizer off hard surfaces and out of storm drains.', 'fall'],
  ['Winter Dormancy: The grass grows slower, so the job is easier. Don’t get careless. Stay sharp on trimming, edging, and hedges.', 'winter'],
  ['Cold Starts: Never run equipment in a closed shed or truck. Engines make carbon monoxide, so start them outside and let them warm up in open air.', 'winter'],
  ['Winter Pruning: Cut at a comfortable height, wear gloves and eye protection, and clean and sharpen blades so they cut with less force.', 'winter'],
  ['Frost Alert: Freezing mornings make steps, trailers, ramps, and grass slick. Walk slowly, wear boots with traction, and hold the rail.', 'winter'],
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
  const mo = d.getMonth() + 1, SEASON = { hot: mo >= 4 && mo <= 10, warm: mo >= 3 && mo <= 11, cool: mo >= 11 || mo <= 3, storm: mo >= 6 && mo <= 11, dry: mo >= 11 || mo <= 5, spring: mo >= 3 && mo <= 5, summer: mo >= 6 && mo <= 8, fall: mo >= 9 && mo <= 11, winter: mo === 12 || mo <= 2, wet: mo >= 6 && mo <= 9, holiday: (mo === 11 && d.getDate() >= 20) || mo === 12 || (mo === 1 && d.getDate() <= 6) };
  const list = TIPS.filter(t => !t[1] || SEASON[t[1]]).map(t => t[0]);   // only tips that fit this time of year
  return { key: "tip-" + ymd, text: list[dayNo % list.length] };
}
