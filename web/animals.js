// Front-facing companions share a silhouette with their relatives. Each has its own
// markings, ear or fin proportions and gaze. This geometry also generates the iOS set.
const groups = {
  Safari: "lion elephant giraffe hippo rhino warthog meerkat gazelle cheetahCub hyena",
  Cats: "cat tabby siamese calico tiger snowLeopard leopard jaguar cheetah lynx",
  Canines: "fox wolf arcticFox fennec corgi jackal husky coyote dingo redFox",
  Dogs: "dog spaniel labrador beagle dalmatian dachshund retriever basset pug poodle",
  Bears: "bear panda polarBear grizzly koala cub sunBear brownBear blackBear redPanda",
  Rabbits: "rabbit hare bunny jackrabbit cottonTail snowshoeHare pika mountainHare angoraRabbit desertHare",
  Forest: "raccoon badger otter ferret skunk marten weasel mink stoat wolverine",
  Small: "mouse hamster gerbil chinchilla dormouse rat vole guineaPig fieldMouse woodMouse",
  Primates: "monkey capuchin tamarin macaque baboon chimpanzee gorilla orangutan gibbon lemur",
  Antlers: "deer reindeer elk moose fallowDeer stag caribou roeDeer sikaDeer muleDeer",
  Horns: "cow bull bison yak ox buffalo calf longhorn zebu wildebeest",
  Wool: "sheep lamb goat ram alpaca llama ibex angoraGoat mouflon merino",
  Horses: "horse pony zebra donkey mustang foal mule wildHorse shetland quagga",
  Frogs: "frog treeFrog toad bullfrog glassFrog rainFrog dartFrog marshFrog leopardFrog reedFrog",
  Fish: "fish clownfish koi goldfish butterflyfish angelfish tang guppy betta sunfish",
  Ocean: "whale dolphin orca blueWhale beluga porpoise narwhal humpback pilotWhale spermWhale",
  Reef: "octopus squid cuttlefish dumboOctopus nautilus kraken bobtailSquid giantSquid reefSquid blueRingOctopus",
  Bugs: "bee ladybug beetle firefly bumblebee hornet wasp scarab cricket ant",
  Wings: "butterfly lunaMoth monarch swallowtail damselfly moth dragonfly blueMorpho atlasMoth lacewing",
  Shells: "turtle tortoise terrapin seaTurtle boxTurtle loggerhead hawksbill leatherback greenTurtle paintedTurtle",
  Spines: "hedgehog porcupine echidna tenrec seaUrchin pufferfish blowfish hedgehogFish lionfish spinyMouse",
};
const p = (path, colour = "b") => ["p", path, colour];
const c = (x, y, radius, colour = "b") => ["c", x, y, radius, colour];
const stroke = (path, width = 3, colour = "d") => ["s", path, width, colour];
const mirror = ([type, path, ...rest]) => type === "c" ? [type, 100-path, ...rest] :
  [type, path.replace(/(\d+) (\d+)/g, (_, x, y) => (100-Number(x))+" "+y), ...rest];
const pair = (...parts) => [...parts, ...parts.map(mirror)];
function draw(group, name, i) {
  const back = [], front = [], face = [], eyes = [];
  const side = 17 + i%4, top = 5 + i%5*2, radius = group === "Dogs" || group === "Primates" || name === "elephant" ? 36 + i%3 : 32 + i%3;
  let y = 49, spread = 15, body = [c(50,56,radius)], nose = true;
  const ears = () => pair(p('M20 46L'+side+' '+top+'Q35 12 45 30Z'), p('M24 36L23 '+(top+11)+'L35 29Z',"l"));
  switch (group) {
    case "Safari":
      if (name === "lion") for(let n=0;n<10;n++) back.push(c(Math.round(50+34*Math.cos(n*.628)),Math.round(50+34*Math.sin(n*.628)),13,"d"));
      if (name === "elephant") {
        back.push(...pair(c(21,46,21,"d")));
        face.push(stroke("M50 63Q44 95 65 84",14),stroke("M50 61Q46 88 65 82",9,"l"));
        nose=false;
      } else if(name === "giraffe" || name === "gazelle") {
        back.push(...pair(stroke("M35 34L29 10",6),c(29,9,6,"a"),p("M35 37Q9 18 5 22Q9 46 35 37Z")));
        front.push(...pair(c(29,61,5,"d"),c(39,33,5,"d")));
      } else if (name !== "lion") back.push(...pair(c(24,28,12),c(24,28,7,"l")));
      if (name === "rhino") front.push(p("M42 60L50 31L58 60Z","w"));
      if (name === "hippo" || name === "warthog") {
        face.push(...pair(c(41,69,17,"l"),c(41,65,4,"d"),p("M27 76L31 65L35 76Z","w")));
        nose=false;
      }
      break;
    case "Cats": case "Canines":
      back.push(...ears());
      if (name === "husky" || name === "wolf") front.push(...pair(p("M19 35Q36 32 50 65L33 58Z","l")));
      if (name === "arcticFox" || name === "siamese") front.push(...pair(c(35,49,12,"d")));
      if (name === "corgi" || name === "calico") front.push(p("M46 24L54 24L63 65L36 65Z","w"));
      if (name === "fennec" || name === "lynx") back.push(...pair(p("M20 43L5 1L43 28Z","d")));
      if (name === "cheetah" || name === "leopard") front.push(...pair(c(24,43,4,"d"),c(30,32,3,"d"),c(42,39,3,"d")));
      if (group === "Cats") front.push(...pair(stroke("M28 63L7 59M28 68L9 73",2)));
      else front.push(p("M17 52Q30 51 50 66Q70 51 83 52Q76 87 50 89Q24 87 17 52Z","l"));
      if (["tiger","tabby"].includes(name)) front.push(p("M31 28L39 40L39 25L50 39L60 25L61 40L69 28Q50 17 31 28Z","d"));
      break;
    case "Dogs":
      front.push(...pair(p('M33 26Q5 '+(18+i)+' 6 65Q11 83 24 72L30 51Z',"d")));
      front.push(c(50,74,7,"a")); break;
    case "Rabbits": case "Horses":
      back.push(...pair(p('M30 38Q'+(7+i)+' 1 26 2Q39 2 41 36Z'),stroke("M28 13L33 30",6,"l")));
      if (group === "Horses") front.push(p("M33 27Q44 3 68 14L54 25L64 26L42 40L45 28Z","d"));
      else front.push(p("M45 68L55 68L55 79L45 79Z","w")); break;
    case "Antlers": case "Horns": case "Wool":
      back.push(...pair(p("M32 35Q13 21 4 33Q8 49 28 46Z","d")));
      if (group === "Antlers") back.push(...pair(stroke('M36 35Q17 21 '+side+' 5M23 23L8 18M31 29L33 12',6)));
      else back.push(...pair(p('M42 31Q14 35 11 '+top+'Q22 20 36 16Z',"a")));
      if (group === "Wool") front.push(...pair(c(28,34,12,"l"), c(40,26,13,"l")),c(50,25,12,"l"));
      break;
    case "Bears": case "Primates": case "Small": case "Forest":
      back.push(...pair(c(side,group === "Primates"?50:30,14+i%3,"d"),c(side,group === "Primates"?50:30,9,"l")));
      if (group === "Primates") front.push(...pair(c(36,51,17,"l")),c(50,66,18,"l"));
      if (group === "Forest" || name === "panda") front.push(...pair(c(35,51,13,"d")));
      if (group === "Small") back.push(stroke("M58 85Q96 94 92 62",5));
      break;
    case "Frogs":
      back.push(...pair(c(28,33,17))); y = 33; spread = 22; nose = false;
      face.push(stroke("M31 60Q50 77 69 60",3,"k"),...pair(c(25,53,5,"l"))); break;
    case "Fish": case "Ocean":
      nose = false; body = [c(50,52,36)];
      back.push(...pair(p('M23 53Q0 '+(32+i)+' 2 75L28 67Z',"d")));
      if (group === "Fish") back.push(p("M31 24Q48 1 66 9L62 25Z","d"));
      else if (name === "narwhal") front.push(p("M44 28L50 1L56 28Z","a"));
      else back.push(...pair(stroke("M50 23Q50 5 33 8",5,"l")));
      front.push(p("M19 69Q50 59 81 69Q50 99 19 69Z","l"));
      face.push(group === "Fish" ? c(50,62,6,"a") : stroke("M42 60Q50 67 58 60",3,"k")); break;
    case "Reef":
      nose = false; body = [c(50,40,32)]; y=40;
      back.push(...pair(stroke('M25 51Q25 84 9 '+(78+i)+'M41 63Q38 99 27 88',12)));
      face.push(stroke("M44 52Q50 59 56 52",3,"k")); break;
    case "Bugs": case "Wings":
      nose = false; y=41; spread=12;
      back.push(...pair(stroke('M40 38Q36 9 '+side+' 8',3), c(side,8,5,"a")));
      if (group === "Wings") back.push(...pair(p("M48 48Q1 1 2 38Q3 58 19 59Q1 91 31 85L50 59Z","d"),c(17,40,8,"l"),c(27,69,5,"a")));
      else back.push(...pair(c(22,57,19,"l")));
      body = [c(50,69,21),p("M29 62L71 62L69 70L31 70Z","d"),c(50,42,23)];
      face.push(stroke("M45 51Q50 56 55 51",2,"k")); break;
    case "Shells":
      back.push(c(50,52,42,"d"),...pair(c(16,33,10), c(25,84,11)));
      body=[c(50,55,27)]; break;
    case "Spines":
      for(let j=0;j<14;j++){
        const a=j*Math.PI/7, x=Math.round(50+47*Math.cos(a)), z=Math.round(50+47*Math.sin(a));
        back.push(p('M'+(x-2)+' '+z+'L'+Math.round(50+29*Math.cos(a-.42))+' '+Math.round(50+29*Math.sin(a-.42))+'L'+Math.round(50+29*Math.cos(a+.42))+' '+Math.round(50+29*Math.sin(a+.42))+'Z',"d"));
      }
      body=[c(50,50,34)]; break;
  }
  // A blaze, a cap, spots, cheek markings, bands or a tuft.
  const marks = [
    [c(50,y-14,4,"l")], [p("M41 27L50 42L59 27Z","l")], [c(38,y-12,7,"d")],
    [c(46,y-12,3,"l"),c(55,y-15,4,"l")], pair(c(32,y+12,4,"l")),
    [p("M40 31L47 21L50 27L56 20L60 31Z","d")],
    pair(c(32,y+11,3,"d"),c(38,y+15,2,"d")), [stroke("M43 32L47 38M51 31L55 37",3)],
    [p("M43 27L50 23L57 27L50 36Z","a")], pair(stroke("M28 55L36 60",4,"l"))
  ];
  const offset = (Object.keys(groups).indexOf(group)+i)%10;
  if (nose) {
    if (["Horses","Horns"].includes(group)) face.push(...pair(c(44,68,13,"l"),c(43,67,3,"d")));
    else face.push(...pair(c(44,66,9,"l")),p("M44 59Q50 56 56 59Q50 70 44 59Z","k"),stroke("M50 64L50 68",2,"k"));
  }
  spread += i%3-1;
  eyes.push([50-spread,y,6],[50+spread,y,6]);
  return {eyes, parts:[...back,...body,...front,...marks[offset],...face]};
}
export function expand(flock) {
  for (const [family, list] of Object.entries(groups)) list.split(" ").forEach((name,i) => {
    flock[name] = { ...draw(family,name,i), family };
  });
}
