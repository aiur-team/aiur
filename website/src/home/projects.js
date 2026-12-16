// Each digit is a two-bit mask for a pair of machines in travel order.
// 1 visits the first, 2 the second, 3 both. The project does not own the timing.
export const projects=[
 ['Skyport','Build a flying game.',         '311','City grid','Skyline','Control tower','Jet'],
 ['Block tower','Build a falling-block puzzle.', '132','Base','Blue layer','Upper tiers','Gold piece'],
 ['Blockchain','Link a chain of blocks.',  '213','First node','Second node','Third node','Live circuit'],
 ['Wind island','Build a wind-powered island.', '322','Sea','Cliffs','Trees','Turbine'],
 ['Rover','Build a solar rover.',          '231','Wheelbase','Armor','Solar array','Cameras'],
 ['Lunar observatory','Track stars from the moon.', '123','Moon rock','Lab','Dome','Telescope'],
 ['Submarine','Explore a coral reef.',     '312','Ballast','Hull','Viewports','Periscope'],
 ['Pocket synth','Build a tiny synthesizer.', '232','Case','Keyboard','Controls','Meters'],
 ['Lighthouse','Light a rocky harbor.',    '113','Reef','Tower','Lantern room','Beacon'],
 ['Greenhouse','Grow a glass garden.',     '321','Garden bed','Seedlings','Canopy','Flowers']
].map(([title,ask,route,...parts],id)=>({id,title,ask,pairs:Array.from(route,Number),parts}));
export const inputs=['Text message','Voice note','Live conversation'];
export const paint=['#55eaff','#ffbe58','#d9a2ff','#6affbb','#ff9c6a','#b4baff','#f8e87e','#ff90ce','#9ee3ff','#b1fa6b'];
// Physical heights at the four grips, measured above the pallet.
export const heights=[
 [10,34,44,64],[26,28,49,62],[24,38,52,66],[17,35,38,65],[15,29,40,58],
 [14,29,42,60],[15,31,34,54],[10,18,28,38],[13,40,52,61],[12,27,48,53]
];
