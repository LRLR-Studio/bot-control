// A layout file with two projects, groups, older names and seats, all made up, for the tests of the map, the panel and the worker
// (test-only; never loaded by the plugin). Bots are written by name, so a test may give them any id.
import './layout.js'
const B = (globalThis as any).BotLayout

export const RAW: any = {
  v: 1, owner: { names: ["Sam","샘"] }, shared: { name: 'Shared' },
  projects: [
    {"id":"harbor","name":"Harbor Works","short":"Harbor","side":"left","match":["HARBOR-","HARBOR-BERTH-"],"color":{"light":{"line":"#1f6feb","head":"#1158c7","tint":"#4a76b8"},"dark":{"line":"#2f81f7","head":"#79b8ff","tint":"#9ab4d6"}},"groups":[{"id":"docks","name":"Docks"},{"id":"cargo","name":"Cargo"},{"id":"crew","name":"Crew"},{"id":"lights","name":"Lights"},{"id":"slipway","name":"Slipway"}]},
    {"id":"meadow","name":"Meadow","short":"Meadow","side":"right","match":["MEADOW-"],"color":{"light":{"line":"#a8460b","head":"#8a3707","tint":"#a5663f"},"dark":{"line":"#db6d28","head":"#ffa657","tint":"#d3a283"}},"groups":[{"id":"seeds","name":"Seeds"},{"id":"paths","name":"Paths"},{"id":"harvest_press","name":"Harvest & Press"},{"id":"barn","name":"Barn"}]}
  ],
  bots: {
    "LEAD": {"project":"shared","role":"manager","order":1,"label":"LEAD","icon":"shield","seat":"lead"},
    "HELPER": {"project":"shared","role":"ops","order":2,"label":"HELPER","icon":"wrench","seat":"helper"},
    "HARBOR-BERTH-GIFT-CARDS": {"project":"harbor","group":"docks","order":1,"label":"Gift Cards","icon":"ticket","seat":"harbor-gift-cards"},
    "HARBOR-BOAT-REPAIRS": {"project":"harbor","group":"docks","order":2,"label":"Boat Repairs","icon":"lifebuoy","seat":"harbor-boat-repairs"},
    "HARBOR-TIDE-WATCHER": {"project":"harbor","group":"docks","order":3,"label":"Tide Watcher","icon":"radar","seat":"harbor-tide-watcher"},
    "HARBOR-PIER-LOADER": {"project":"harbor","group":"cargo","order":1,"label":"Pier Loader","icon":"inbox","seat":"harbor-pier-loader"},
    "HARBOR-PIER-WEIGHER": {"project":"harbor","group":"cargo","order":2,"label":"Pier Weigher","icon":"inbox","seat":"harbor-pier-weigher"},
    "HARBOR-TUGBOAT": {"project":"harbor","group":"cargo","order":3,"label":"Tugboat","icon":"globe","seat":"harbor-tugboat"},
    "HARBOR-SAILING-PLANNER": {"project":"harbor","group":"cargo","order":4,"label":"Sailing Planner","icon":"map","seat":"harbor-sailing-planner"},
    "HARBOR-CREW-ROSTERS": {"project":"harbor","group":"crew","order":1,"label":"Crew Rosters","icon":"users","seat":"harbor-crew-rosters"},
    "HARBOR-CREW-TRAINING": {"project":"harbor","group":"crew","order":2,"label":"Crew Training","icon":"users","seat":"harbor-crew-training"},
    "HARBOR-PASSENGER-MESSAGES": {"project":"harbor","group":"crew","order":3,"label":"Passenger Messages","icon":"inbox","seat":"harbor-passenger-messages"},
    "HARBOR-STORM-WATCHER": {"project":"harbor","group":"lights","order":1,"label":"Storm Watcher","icon":"radar","seat":"harbor-storm-watcher"},
    "HARBOR-SLIPWAY-KEEPER": {"project":"harbor","group":"slipway","order":1,"label":"Slipway Keeper","icon":"lifebuoy","seat":"harbor-slipway-keeper"},
    "HARBOR-LAPTOP": {"project":"harbor","role":"remote","order":0,"label":"Laptop","icon":"globe","seat":"harbor-laptop"},
    "HARBOR-LEAD": {"project":"harbor","role":"manager","order":1,"label":"Manager","icon":"flag","was":["HARBOR-SKIPPER","SKIPPER","CAPTAIN"],"seat":"harbor-lead"},
    "HARBOR-HELPER": {"project":"harbor","role":"ops","order":2,"label":"Ops","icon":"wrench","seat":"harbor-helper"},
    "MEADOW-LEAD": {"project":"meadow","role":"manager","order":1,"label":"Manager","icon":"flag","seat":"meadow-lead"},
    "MEADOW-HELPER": {"project":"meadow","role":"ops","order":2,"label":"Ops","icon":"wrench","seat":"meadow-helper"},
    "MEADOW-LANTERN": {"project":"meadow","group":"seeds","order":1,"label":"Lantern","icon":"eye","seat":"meadow-lantern"},
    "MEADOW-OTTER": {"project":"meadow","group":"seeds","order":2,"label":"Otter","icon":"doc","seat":"meadow-otter"},
    "MEADOW-JUNIPER": {"project":"meadow","group":"seeds","order":3,"label":"Juniper","icon":"doc","seat":"meadow-juniper"},
    "MEADOW-PATHS": {"project":"meadow","group":"paths","order":1,"label":"Paths","icon":"compass","seat":"meadow-paths"},
    "MEADOW-HARVEST": {"project":"meadow","group":"harvest_press","order":1,"label":"Harvest","icon":"calendar","was":["MEADOW-OLD-HARVEST"],"seat":"meadow-harvest"},
    "MEADOW-APPLE-PRESS": {"project":"meadow","group":"harvest_press","order":2,"label":"Apple Press","icon":"server","was":["MEADOW-PRESS"],"seat":"meadow-apple-press"},
    "MEADOW-SPARROW": {"project":"meadow","group":"harvest_press","order":3,"label":"Sparrow","icon":"calendar","seat":"meadow-sparrow"},
    "MEADOW-VISITORS": {"project":"meadow","group":"barn","order":1,"label":"Visitors","icon":"ticket","seat":"meadow-visitors"},
    "MEADOW-MARKET": {"project":"meadow","group":"barn","order":2,"label":"Market","icon":"hash","seat":"meadow-market"}
  }
}
// Seats found ahead of time for the bots above (layout.js cleanSeats says the form): the circles by a search that began at random places, the bots by the
// map's own rule (createSeats), the cameras from both. The barn has none: its circle is found by rule.
export const SEATS: any = {"spheres":{"-1:docks":[-883.5,-145.2,294.7,176.2],"-1:cargo":[-1186.8,505.5,1216,320.1],"-1:crew":[-766.5,195.9,292,175.8],"-1:lights":[31.4,-97.8,1024.3,203.4],"-1:slipway":[-408.9,84.3,875.7,182.2],"-1:coordination":[158,430.3,485.4,213.6],"1:coordination":[492.4,-108.5,279.2,160.1],"1:seeds":[663.9,241.9,223,249.3],"1:paths":[1101.7,373.6,217.2,186.2],"1:harvest_press":[1266.9,-80.8,428.1,292.3]},"seats":{"lead":["top",11.4,-139.6,36.9],"helper":["low",-11.4,139.6,-36.9],"harbor-gift-cards":["-1:docks",-852.9,-170.2,216.8],"harbor-boat-repairs":["-1:docks",-884.9,-67.9,294.5],"harbor-tide-watcher":["-1:docks",-857.9,-228.7,369.1],"harbor-pier-loader":["-1:cargo",-1113.1,507,1140.2],"harbor-pier-weigher":["-1:cargo",-1185.1,616.2,1101.6],"harbor-tugboat":["-1:cargo",-1205.4,395.9,1301.1],"harbor-sailing-planner":["-1:cargo",-1185,231,1147.3],"harbor-crew-rosters":["-1:crew",-726,264.8,332.8],"harbor-crew-training":["-1:crew",-726.6,186.8,404.4],"harbor-passenger-messages":["-1:crew",-771.4,311.2,277.6],"harbor-storm-watcher":["-1:lights",77.5,-109.5,999.2],"harbor-slipway-keeper":["-1:slipway",-423.4,53.8,785.4],"harbor-laptop":["-1:coordination",188.5,495.6,492],"harbor-lead":["hub",-245,0,76],"harbor-helper":["-1:coordination",98.6,317.6,428.2],"meadow-lead":["hub",245,0,-76],"meadow-helper":["1:coordination",477.3,-84.9,336],"meadow-lantern":["1:seeds",680.6,188.3,263.7],"meadow-otter":["1:seeds",582.6,267.3,209.1],"meadow-juniper":["1:seeds",615,385.4,262.4],"meadow-paths":["1:paths",1090.5,433.3,300.9],"meadow-harvest":["1:harvest_press",1344.4,-88.8,479.9],"meadow-apple-press":["1:harvest_press",1367.7,22.6,517],"meadow-sparrow":["1:harvest_press",1336.5,-194.1,536.5]},"turn":{"1":[[0.27,1130,678,0],[0.283,1403,681.2,37.3],[0.283,1811,817.8,158.9],[0.469,2066,815.7,367],[0.469,2355,620.6,481.4],[0.469,2508,306.3,528.8],[0.469,2457,-212.2,515.1],[-0.12,2644,-596.5,-59.2],[-0.12,2304,-794.2,-15],[-0.12,1845,-832.2,46.5],[-0.12,1352,-696.7,116.3],[-0.12,1114,-477.2,118.5],[-0.12,1029,-274.9,98],[-0.12,978,-82.7,90.8],[0.469,1386,112.4,-214.2],[0.376,1165,285.1,-136.7]],"-1":[[0.27,1130,-678,0],[-0.12,1352,-313.8,210.5],[-0.12,1335,-46.7,200.9],[0.004,1352,292.2,190.8],[0.004,1471,486.3,211.8],[0.004,1760,584.8,183],[-0.12,2134,836.9,125],[-0.12,2542,925.2,119.9],[-0.12,2848,869.3,137.8],[0.314,3137,551,608.1],[0.314,3426,131.8,703.5],[0.283,3460,-214.9,691.9],[0.283,3273,-541,636.4],[0.469,3035,-893,570.7],[0.469,2440,-978.2,325.2],[0.469,1743,-863.3,60.2]]},"tall":{"-1:docks":[-517.7,-460.3,0.97,155.7],"-1:cargo":[-530.7,446.5,1.03,182.7],"-1:crew":[-77.3,477.7,0.98,157.5],"-1:lights":[-269.4,-261.4,1.03,144.6],"-1:slipway":[-559.6,-84.7,1.05,146.4],"-1:coordination":[-260,205.5,1.04,154.4],"1:coordination":[285.3,-197.1,1.01,141.1],"1:seeds":[461.7,458.7,0.98,156.7],"1:paths":[575.9,-121.7,0.98,136.9],"1:harvest_press":[539.7,-452.8,1.03,165.4]},"tallTurn":{"1":[[0.27,1130,306.1,0],[0.159,1199,341.9,42.3],[0.004,1352,293.9,31.5],[-0.12,1437,144,-17.2],[-0.12,1471,-42.2,-44.3],[-0.12,1420,-224.8,-59],[-0.12,1318,-286.8,-58.7],[-0.12,1148,-334.6,-43.9],[-0.12,1029,-327.4,-15],[-0.058,893,-269.5,-9.1],[0.004,893,-194,-18.7],[0.035,893,-106.3,-21.9],[0.469,893,4.6,-250.4],[0.376,893,108.2,-208.6],[0.283,893,185.6,-107.4],[0.283,893,254.4,-56.9]],"-1":[[0.27,1130,-306.1,0],[0.345,961,-288.7,-7.3],[0.345,893,-218.9,-15.4],[0.376,893,-136.8,-55.4],[0.376,893,-13.6,-84.1],[-0.089,893,51.8,133.2],[-0.12,893,169.6,98.1],[-0.12,944,274.8,31],[-0.12,1012,322.3,-42.4],[-0.12,1165,338.9,-96],[-0.12,1335,337.5,-96.9],[-0.12,1437,230.6,-81.1],[-0.12,1471,48.3,-50.5],[0.097,1471,-169.2,39.7],[0.252,1369,-278.3,78.1],[0.252,1216,-312.2,56.4]]}}
export const LAYOUT = B.read(RAW)
// What goes with a snapshot; the same with seats.
export const VIEW = B.view(LAYOUT, { rev: 'two' }), SEATED = B.view(LAYOUT, { rev: 'two-seats', seats: SEATS })
// The same with small made-up pictures, and what the request 'art' answers for them.
const svg = (w: number, h: number, body: string) => ({ type: 'image/svg+xml', data: btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`) })
export const PICTURED = B.view({ ...LAYOUT, projects: LAYOUT.projects.map((p: any, i: number) => ({ ...p, logo: { file: 'x.svg', style: i ? 'plate' : 'tint' } })) }, { rev: 'two-art', seats: SEATS, art: { shared: 1, 'icon-harbor': 1, 'icon-meadow': 1, 'logo-harbor': 4, 'logo-meadow': 2 } })
export const ART = { rev: 'two-art', art: {
  shared: svg(96, 96, '<rect width="96" height="96" fill="#a86"/>'), 'icon-harbor': svg(96, 96, '<rect width="96" height="96" fill="#28f"/>'), 'icon-meadow': svg(96, 96, '<rect width="96" height="96" fill="#131"/><path d="M12 30h72v36H12z" fill="#e82"/>'),
  'logo-harbor': svg(1200, 300, '<path d="M0 0h340v300H0zM420 0h780v300H420z"/>'), 'logo-meadow': svg(500, 250, '<path d="M50 55h400v131H50z" fill="#e82"/>') } }
// For createService: a layout file that is read already.
export const twoProjects: any = { read: () => ({ layout: LAYOUT, view: VIEW, art: {}, problem: '' }) }
export const metaOf = (bots: any[]) => B.classifyBots(bots, LAYOUT)
// For snapshots whose bots go by a short name: { SAM: 'coordination', TUGBOAT: 'cargo' } -> what the worker says of them, all in
// the first project under the names HARBOR-…, each in the group given here.
export const metaIn = (groups: Record<string, string>) => {
  const all = metaOf(Object.keys(groups).map(id => ({ id: 'id ' + id, name: id === 'SAM' ? 'HARBOR-LEAD' : 'HARBOR-' + id })))
  return Object.fromEntries(Object.entries(groups).map(([id, group]) => [id, { ...all['id ' + id], id, group }])) as any
}
