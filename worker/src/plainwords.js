// Made for Guy. TMDB has no tags at all for about a third of factual series ("The Most Extreme" is only "Documentary, USA").
// For a documentary or reality title that fits no subject, its name, its description and its channel say what it is about.
// Each line: series row, film row, words, channels that count as a hint.
const SUBJECTS = [
  ["animals-docs-series", "animals-docs", /\b(animals?|wildlife|predators?|creatures?|mammals?|reptiles?|snakes?|crocodiles?|alligators?|gators?|lions?|tigers?|leopards?|cheetahs?|bears?|grizzl(?:y|ies)|wol(?:f|ves)|elephants?|gorillas?|apes?|chimps?|chimpanzees?|monkeys?|meerkats?|penguins?|birds?|eagles?|dogs?|pupp(?:y|ies)|cats?|kittens?|pets?|vets?|veterinar\w+|zoos?|safari|species|big cats?|hippos?|insects?|spiders?|elefant\w*|tiere?|animaux|animales|animali)\b/gi, /animal planet|nat geo wild|love nature|sky nature/i],
  ["nat-ocean", "whales", /\b(oceans?|sharks?|whales?|dolphins?|coral|reefs?|underwater|undersea|deep sea|marine life|orcas?)\b/gi, null],
  ["nature-docs-series", "nature-docs", /\b(nature|natural world|wilderness|rainforests?|jungles?|savannah?|national parks?|ecosystems?|habitats?|landscapes?|swamplands?|wetlands?|woodlands?|wild)\b/gi, /nat geo wild|love nature|sky nature/i],
  ["dinosaurs-series", "dinosaurs", /\b(dinosaurs?|jurassic|prehistoric|t\.? ?rex|fossils?|pal(?:a)?eontolog\w+)\b/gi, null],
  ["nat-earth", "nature-docs", /\b(volcano(?:es)?|earthquakes?|tornado(?:es)?|hurricanes?|storms?|tsunamis?|extreme weather|geolog\w+|natural disasters?)\b/gi, /weather channel/i],
  ["nat-survival", "wilderness-survival", /\b(survive|survival(?:ists?)?|off[- ]the[- ]grid|bushcraft|expeditions?|alaskan?|homestead\w*)\b/gi, null],
  ["space-docs-series", "space-docs", /\b(outer space|space (?:race|station|shuttle|travel|exploration|program)|spacecraft|nasa|astronauts?|astronom\w+|cosmos|cosmic|universe|galax(?:y|ies)|planets|solar system|black holes?|apollo|telescopes?)\b/gi, null],
  ["crime-docs-series", "crime-docs", /\b(murder(?:s|ed|ers?)?|killers?|homicides?|serial killers?|detectives?|crimes?|criminals?|police|cops|forensics?|prisons?|jails?|mafia|mobsters?|gangs?|drug (?:lords?|cartels?)|cartels?|prosecutors?|convicted|cold cases?|kidnap\w*|fugitives?|heists?)\b/gi, /investigation discovery|oxygen|court tv|true crime/i],
  ["tv-hor-paranormal", null, /\b(ghosts?|haunted|hauntings?|paranormal|psychics?|poltergeists?|ufos?|aliens|bigfoot|sasquatch|cryptids?|supernatural|exorcis\w+)\b/gi, /travel channel/i],
  ["food-docs-series", "food-docs", /\b(food|chefs?|cooking|cuisines?|restaurants?|recipes?|baking|bakers?|barbecue|bbq|street food|kitchens?|wine|eat(?:s|ing)?)\b/gi, /food network|cooking channel/i],
  ["tv-travel", null, /\b(travels?|travell?ers?|travell?ing|journeys? (?:through|across|around|along)|road trip|destinations?|railway journeys?|grand tours?)\b/gi, /travel channel/i],
  ["tv-sp-motor", null, /\b(cars?|trucks?|motorcycles?|motorbikes?|choppers?|hot rods?|garages?|mechanics?|racing|nascar|formula (?:1|one)|tow(?:ing)?|muscle cars?|dragsters?)\b/gi, /motortrend|velocity|speed channel/i],
  ["trains-series", "trains", /\b(trains?|railways?|railroads?|locomotives?|locomotion|steam engines?)\b/gi, null],
  ["pl-planes-series", null, /\b(planes?|airplanes?|aeroplanes?|aircraft|aviation|airlines?|air crash|pilots?|fighter jets?|helicopters?|blue angels)\b/gi, /smithsonian channel/i],
  ["sports-docs-series", "sports-docs", /\b(sports?|football|soccer|basketball|baseball|hockey|boxing|boxers?|athletes?|olympics?|olympians?|tennis|cricket|rugby|wrestl\w+|nfl|nba|mlb|ufc|coach(?:es)?|quarterback|championships?|surf(?:ers|ing))\b/gi, /espn|nfl network|golf channel/i],
  ["tv-arts-music-docs", "music-docs", /\b(music|musicians?|bands?|singers?|songs?|songwriters?|albums?|rock (?:and|'?n'?|&) roll|hip[- ]hop|rappers?|jazz|blues|k-?pop|bts|concerts?|composers?)\b/gi, /mtv|vh1|bet\b/i],
  ["art-docs-series", "art-docs", /\b(arts?|artists?|painters?|paintings?|sculpt\w+|architects?|architecture|photograph(?:y|ers?)|interiors?|designers?|museums?|galler(?:y|ies))\b/gi, /ovation|sky arts/i],
  ["tc-medicine-series", null, /\b(doctors?|surgeons?|surger(?:y|ies)|hospitals?|patients?|medicine|medical|nurses?|midwi(?:fe|ves)|diseases?|mental (?:health|illness)|human body)\b/gi, null],
  ["tv-doc-howthings", null, /\b(engineer(?:s|ing)?|inventions?|inventors?|machines?|megastructures?|how it'?s made|factor(?:y|ies)|gadgets?|construction|skyscrapers?|bridges?|technolog(?:y|ies)|jobs)\b/gi, /science channel/i],
  ["doc-science-series", "doc-science", /\b(science|scientists?|scientific|physics|chemistry|biology|quantum|evolution|genetics?|dna|brains?|experiments?|myths? busted)\b/gi, /science channel|curiosity/i],
  ["tv-history-docs", null, /\b(history|historical|historians?|ancient|empires?|pharaohs?|egypt(?:ian)?|rom(?:e|ans?)|vikings?|medieval|centur(?:y|ies)|archaeolog\w+|kings?|queens?|tudors?|world war|wwi{1,2}|ww2|nazis?|hitler|civil war|cold war|battles?|soldiers?|warriors?|dynast(?:y|ies)|treasures?|jfk|presidents?)\b/gi, /^history|military|smithsonian channel/i],
];
const count = (re, s) => new Set((String(s || "").match(re) || []).map(x => x.toLowerCase())).size;

/** Up to two rows for a factual title: a word in the name counts three, a word in the description one, the channel one. */
export function rowsFromWords(type, { name, overview, networks }, least = 2) {
  const scored = [];
  SUBJECTS.forEach(([series, film, re, net], i) => {
    const id = type === "series" ? series : film;
    if (!id) return;
    const words = 3 * count(re, name) + Math.min(4, count(re, overview));
    const hint = net && (networks || []).some(n => net.test(n)) ? 1 : 0;
    const only = hint && /animal planet|nat geo wild|investigation discovery|food network/i.test((networks || []).join()) ? 1 : 0;   // channels about one thing
    if (words + hint + only >= least) scored.push([words + hint + only, -i, id]);
  });
  scored.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const out = [];
  for (const [n, , id] of scored) if (out.length < 2 && !out.includes(id) && (!out.length || (n >= 3 && n * 2 >= scored[0][0]))) out.push(id);
  return out;
}
