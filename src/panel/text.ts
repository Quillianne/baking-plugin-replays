/** The words of the page, in the language of the app. */

import type { Happening, Kind, Play, Shown, Tag } from "../contract.ts";
import type { Model } from "../front.ts";
import type { Told } from "../moments.ts";

type Counts = Record<Kind, [one: string, several: string]>;

/** Such as `, after a save and 2 crossbars`. */
function listed(word: string, events: Happening[], counts: Counts): string {
  // The game does not say what it was.
  const kinds = [...new Set(events.map(({ kind }) => kind))].filter((kind) => kind !== "highlight");
  if (kinds.length === 0) return "";
  const parts = kinds.map((kind) => {
    const count = events.filter((event) => event.kind === kind).length;
    return count === 1 ? counts[kind][0] : `${count} ${counts[kind][1]}`;
  });
  const last = parts.pop() ?? "";
  return `, ${word} ${parts.length ? `${parts.join(", ")} ${text.and} ` : ""}${last}`;
}

const en = {
  title: "Replays",
  blue: "Blue",
  orange: "Orange",
  follow: "Back to the game",
  choose: "Choose a replay",
  open: "Open in the game",
  previous: "Previous",
  next: "Next",
  propose: "Offer to install it",
  nets: "The goals, from the front",
  blueNet: "Blue goal",
  orangeNet: "Orange goal",
  parts: "Parts of the analysis",
  summary: "Summary",
  players: "Players",
  moments: "Moments",
  fieldPart: "Field",
  highlights: "Key moments",
  player: "Player",
  everybody: "Everyone",
  allPlayers: "All the players",
  thatIsMe: "That’s me",
  itIsYou: "This is you",
  confirmMe: "Confirm it in the window of BakingCore.",
  whereTheyPlayed: "Where they played",
  theirMoments: "Their moments",
  averageNote: "The mark shows the average of the players of the match.",
  progression: "Progression",
  mode: "Mode",
  theirMatches: "These matches",
  progress: {
    evolution: "Evolution",
    average: "Average",
    last: (count: number) => `Last ${count}`,
    before: (value: string) => `before: ${value}`,
    summary: (matches: number, wins: number) =>
      `${matches === 1 ? "Last match" : `Last ${matches} matches`}, ${wins === 1 ? "1 win" : `${wins} wins`}`,
    size: (size: number) => `${size} v ${size}`,
    fromTo: (least: string, most: string) => `From ${least} to ${most}`,
    duels: "Duels won",
    boost: "Boost per minute",
    empty: "Time without boost",
    won: "Won",
    lost: "Lost",
    drawn: "Drawn",
    reading: "Reading your last replays…",
    measuring: "More figures are on their way. This takes a second or two for each new replay.",
    none: "None of the replays of this PC has you in it.",
    unknownMe: "Play a match with BakingCore open first: this is how it knows which player you are.",
    tellMe: "You can also open one of your replays, click on your name among the players, then on “That’s me”.",
    unreachable: "The replays of this PC cannot be read for now.",
  },
  filtersNote: "These choices also apply to the timeline and to the goals.",
  noneListed: "No moment with these choices.",
  measuringNote: "The figures of the players are on their way.",
  tableNote: "Click a title to sort, or a player to see their page.",
  outOf: (won: number, all: number) => `${won} of ${all}`,
  columns: {
    score: "Score",
    goals: "Goals",
    assists: "Assists",
    saves: "Saves",
    shots: "Shots",
    duels: "Duels won",
    passes: "Passes",
    expected: "Expected goals",
    used: "Used",
    collected: "Collected",
    stolen: "Stolen",
    bigPads: "Big pads",
    smallPads: "Small pads",
    empty: "Time at 0",
    full: "Time at 100",
    speed: "Speed",
    distance: "Distance",
    supersonic: "Supersonic",
    ground: "On the ground",
    lowAir: "Low in the air",
    highAir: "High in the air",
    behindBall: "Behind the ball",
    first: "1st man",
    second: "2nd man",
    third: "3rd man",
  },
  themes: { main: "Main", boost: "Boost", moves: "Moves", place: "Place", plays: "Duels and passes" },
  themeNotes: {
    main: "Duel: two opponents touch the ball at nearly the same time.",
    boost: "100 is a full tank. Stolen: collected in the other half.",
    moves: "As a part of the time played.",
    place: "The 1st man goes to the ball, the 3rd one covers behind.",
  },
  tags: {
    kickoff: "From the kick-off",
    counterAttack: "Counter-attack",
    pressure: "Long pressure",
    pass: "From a pass",
    highBall: "High ball",
    longDistance: "From far away",
    emptyNet: "Empty net",
  } satisfies Record<Tag, string>,
  expected: "Expected goals (estimate)",
  expectedNote: "Expected goals: how many goals the chances were worth.",
  kickoffsWon: "Kick-offs won",
  duelsWon: "Duels won",
  passesMade: "Passes",
  boostStolen: "Boost stolen in the other half",
  teams: "The teams compared",
  teamBoost: "Boost used",
  teamSpeed: "Average speed",
  possession: "Estimated possession",
  control: "Ball control",
  neutral: "Neutral",
  territory: "Ball in the other half",
  boostNote: "For the boost, 100 is a full tank.",
  possessionNote: "Estimated possession goes to the last team that touched the ball.",
  controlNote: (contested: string, free: string) =>
    `A team controls the ball when it has a player within about 10 metres, clearly closer than the other team. Neutral: contested ${contested}, free ${free}.`,
  estimateNote: "Live, possession and place of the ball are estimates, from its touches.",
  playingNote: "While you play, the game hides the boost and the speed of the other team.",
  settings: "Settings",
  settingsNote: "They are those of this computer, even while you look at the matches of another PC.",
  camera: "The camera in a replay",
  startOnMe: "Start a replay on my camera",
  startOnMeNote: "Even when it is opened from the menus of the game. If you are not in it, nothing changes.",
  unknownMe: "To know which player you are, it has to see you play a match first.",
  viewOfMoment: "Go to the view of the player with each moment",
  viewOfMomentNote: "The scorer of a goal, or whoever made the save, for instance.",
  close: "Close",
  cancel: "Cancel",
  on: "On",
  search: "Search",
  bot: "bot",
  thisPc: "This PC",
  otherPc: "the other PC",
  leaveMatch: "Leave the match?",
  leaveMatchText: "A match is being played. Opening the replay in the game leaves it.",
  openAnyway: "Leave and open",
  live: "Live match",
  over: "Seen live",
  inGame: "Open in the game",
  noMoment: "Nothing happened yet",
  goesToMoment: "A click also moves the game, a little before",
  opensToMove: "Open the replay in the game to go to each moment",
  liveNote: "The game cannot go back during a match",
  matchNote: "Made without a replay, from what the game said during the match",
  partial: "The rest of this replay could not be read, probably since an update of the game",
  cursor: "Place in the match",
  mapTime: "Part of the match",
  wholeMatch: "Whole match",
  untilCursor: "Up to the cursor",
  lastSeconds: "Last 30 seconds",
  mapLiveNote: "Each dot is a touch. The game does not tell where the ball is between two touches.",
  netsReplayNote: "For a save, the mark shows where the ball was going in.",
  netsLiveNote: "For a save, the mark shows where the ball was touched.",
  ball: "Ball",
  everyone: "Every touch",
  possessionOfField: "Field possession",
  frontNotes: {
    full: "The stronger the color, the more likely that team is to get a ball played there. On the line, both are even.",
    light: "Around the players, each place goes to the team that can be there first. Far from them, to the team that defends that side.",
  } satisfies Record<Model, string>,
  showMoves: "Way of the ball and speeds",
  showMovesNote: "Dashes: where the ball goes in two seconds if nobody touches it. Arrows: how far each player goes in half a second.",
  lightField: "Lighter field possession",
  lightFieldNote: "Less work for this PC. It leaves out the boost, the height and where the ball goes, and the color no longer fades where both teams are even.",
  heatNote: "The stronger the color, the longer the time spent there. The players are where they were at the cursor.",
  goalOf: (team: string) => `Goal: ${team}`,
  whatToSee: "What the field shows",
  field: "The field from above, with the blue goal on the left",
  loading: "Reading the replay",
  noReplay: "No replay here. The game only keeps those that you save.",
  noResult: "No replay has this name.",
  nothing: "Nothing to show yet",
  nothingText: "Choose a replay, or start a match.",
  unreadable: "This replay cannot be read",
  unreadableText: "The file is damaged, or it is no longer there.",
  offline: (pc: string) => `${pc} is not connected`,
  offlineText: "The page comes back as soon as it is.",
  missing: (pc: string) => `Replays is missing or out of date on ${pc}`,
  missingText: "Its replays can only be read there, by the last version of this plugin.",
  refused: (pc: string) => `${pc} does not share its replays yet`,
  refusedText: "Someone has to accept on that PC, only once.",
  commands: (pc: string) => `${pc} takes no commands from here`,
  asked: "Request sent",
  askedText: (pc: string) =>
    `Someone has to accept on ${pc}. The rest will come by itself.`,
  failed: (reason: string) => `That did not work: ${reason}`,
  kinds: {
    goal: "Goal",
    save: "Save",
    shot: "Shot",
    crossbar: "Crossbar",
    demolition: "Demolition",
    highlight: "Highlight",
    kickoff: "Kick-off",
    duel: "Duel",
    pass: "Pass",
  } satisfies Record<Kind | Play["kind"], string>,
  epicSave: "Epic save",
  tell({ kind, player, other, epic }: Happening): string {
    const what = epic ? "Epic save" : en.kinds[kind];
    const by = player ? `${what} by ${player}` : what;
    if (!other) return by;
    const more = { goal: `, pass from ${other}`, save: ` on a shot by ${other}` };
    if (kind === "demolition") return player ? `${player} demolished ${other}` : `${other} was demolished`;
    return by + (more[kind as "goal" | "save"] ?? "");
  },
  tellMoment({ event, before, after }: Told): string {
    const around = [["after", before], ["then", after]] as const;
    return en.tell(event) + around.map(([word, events]) => listed(word, events, en.counts)).join("");
  },
  tellPlay({ kind, player, team, other }: Play): string {
    const who = player ?? "?";
    if (kind === "pass") return `Pass from ${who} to ${other ?? "?"}`;
    if (kind === "duel") return team === null ? `Even duel, ${who} and ${other ?? "?"}` : `Duel won by ${who} over ${other ?? "?"}`;
    const outcome = team === null ? "Even kick-off" : `Kick-off for ${team === 0 ? "blue" : "orange"}`;
    return player ? `${outcome}, first touch by ${player}` : outcome;
  },
  counts: {
    goal: ["a goal", "goals"],
    save: ["a save", "saves"],
    shot: ["a shot", "shots"],
    crossbar: ["a crossbar", "crossbars"],
    demolition: ["a demolition", "demolitions"],
    highlight: ["a highlight", "highlights"],
  } as Counts,
  and: "and",
};

/** Such as `d’Éclair`. */
const of = (name: string) => (/^[aeiouyàâéèêëîïôöûü]/i.test(name) ? `d’${name}` : `de ${name}`);

const fr: typeof en = {
  title: "Replays",
  blue: "Bleus",
  orange: "Oranges",
  follow: "Revenir au jeu",
  choose: "Choisir un replay",
  open: "Ouvrir dans le jeu",
  previous: "Précédent",
  next: "Suivant",
  propose: "Proposer l’installation",
  nets: "Les cages, vues de face",
  blueNet: "Cage bleue",
  orangeNet: "Cage orange",
  parts: "Parties de l’analyse",
  summary: "Résumé",
  players: "Joueurs",
  moments: "Moments",
  fieldPart: "Terrain",
  highlights: "Moments clés",
  player: "Joueur",
  everybody: "Tous",
  allPlayers: "Tous les joueurs",
  thatIsMe: "C’est moi",
  itIsYou: "C’est toi",
  confirmMe: "Confirme dans la fenêtre de BakingCore.",
  whereTheyPlayed: "Où le joueur a joué",
  theirMoments: "Moments du joueur",
  averageNote: "Le trait montre la moyenne des joueurs du match.",
  progression: "Progression",
  mode: "Mode",
  theirMatches: "Ces matchs",
  progress: {
    evolution: "Évolution",
    average: "Moyenne",
    last: (count) => `${count} derniers`,
    before: (value) => `avant : ${value}`,
    summary: (matches, wins) =>
      `${matches === 1 ? "Dernier match" : `${matches} derniers matchs`}, ${wins < 2 ? `${wins} victoire` : `${wins} victoires`}`,
    size: (size) => `${size} contre ${size}`,
    fromTo: (least, most) => `De ${least} à ${most}`,
    duels: "Duels gagnés",
    boost: "Boost par minute",
    empty: "Temps sans boost",
    won: "Gagné",
    lost: "Perdu",
    drawn: "Nul",
    reading: "Lecture de tes derniers replays…",
    measuring: "D’autres chiffres arrivent. Il faut une à deux secondes par nouveau replay.",
    none: "Tu n’es dans aucun des replays de ce PC.",
    unknownMe: "Joue d’abord un match avec BakingCore ouvert : il sait ainsi quel joueur tu es.",
    tellMe: "Tu peux aussi ouvrir un de tes replays, cliquer sur ton nom parmi les joueurs, puis sur « C’est moi ».",
    unreachable: "Les replays de ce PC ne sont pas accessibles pour le moment.",
  },
  filtersNote: "Ces filtres règlent aussi la frise et les cages.",
  noneListed: "Aucun moment avec ces filtres.",
  measuringNote: "Les chiffres des joueurs arrivent.",
  tableNote: "Un clic sur un titre trie le tableau, un clic sur un joueur ouvre sa fiche.",
  outOf: (won, all) => `${won} sur ${all}`,
  columns: {
    score: "Score",
    goals: "Buts",
    assists: "Passes déc.",
    saves: "Arrêts",
    shots: "Tirs",
    duels: "Duels gagnés",
    passes: "Passes réussies",
    expected: "Buts attendus",
    used: "Utilisé",
    collected: "Ramassé",
    stolen: "Volé en face",
    bigPads: "Gros pads",
    smallPads: "Petits pads",
    empty: "Temps à 0",
    full: "Temps à 100",
    speed: "Vitesse",
    distance: "Distance",
    supersonic: "Supersonique",
    ground: "Au sol",
    lowAir: "En l’air, bas",
    highAir: "En l’air, haut",
    behindBall: "Derrière le ballon",
    first: "1er homme",
    second: "2e homme",
    third: "3e homme",
  },
  themes: { main: "Essentiel", boost: "Boost", moves: "Déplacement", place: "Placement", plays: "Duels et passes" },
  themeNotes: {
    main: "Duel : deux adversaires touchent le ballon presque en même temps.",
    boost: "100 correspond à un réservoir plein. Volé en face : ramassé dans le camp adverse.",
    moves: "En pourcentage du temps de jeu.",
    place: "Le 1er homme va au ballon, le 3e couvre derrière.",
  },
  tags: {
    kickoff: "But sur engagement",
    counterAttack: "Contre-attaque",
    pressure: "Longue pression",
    pass: "Sur une passe",
    highBall: "Ballon haut",
    longDistance: "De loin",
    emptyNet: "Cage vide",
  },
  expected: "Buts attendus (estimation)",
  expectedNote: "Buts attendus : ce que valaient les occasions.",
  kickoffsWon: "Engagements gagnés",
  duelsWon: "Duels gagnés",
  passesMade: "Passes réussies",
  boostStolen: "Boost volé en face",
  teams: "Les équipes comparées",
  teamBoost: "Boost utilisé",
  teamSpeed: "Vitesse moyenne",
  possession: "Possession estimée",
  control: "Contrôle du ballon",
  neutral: "Neutre",
  territory: "Ballon dans le camp adverse",
  boostNote: "Pour le boost, 100 correspond à un réservoir plein.",
  possessionNote: "La possession estimée va à la dernière équipe qui a touché le ballon.",
  controlNote: (contested, free) =>
    `Une équipe contrôle le ballon quand elle a un joueur à moins de 10 mètres environ, nettement plus près que l’autre équipe. Neutre : disputé ${contested}, libre ${free}.`,
  estimateNote:
    "En direct, la possession et la place du ballon sont des estimations, d’après les touches.",
  playingNote: "Quand tu joues, le jeu cache le boost et la vitesse de l’autre équipe.",
  settings: "Réglages",
  settingsNote: "Ce sont ceux de cet ordinateur, même quand tu regardes les matchs d’un autre PC.",
  camera: "La caméra dans un replay",
  startOnMe: "Démarrer un replay sur ma caméra",
  startOnMeNote:
    "Même s’il est ouvert depuis le menu du jeu. Si tu n’y joues pas, rien ne change.",
  unknownMe: "Pour savoir quel joueur tu es, il faut d’abord qu’il te voie jouer un match.",
  viewOfMoment: "Passer à la vue du joueur à chaque moment",
  viewOfMomentNote: "Le buteur pour un but, ou celui qui fait l’arrêt, par exemple.",
  close: "Fermer",
  cancel: "Annuler",
  on: "Sur",
  search: "Rechercher",
  bot: "bot",
  thisPc: "Ce PC",
  otherPc: "l’autre PC",
  leaveMatch: "Quitter le match ?",
  leaveMatchText: "Un match est en cours. Ouvrir le replay dans le jeu le fait quitter.",
  openAnyway: "Quitter et ouvrir",
  live: "Match en direct",
  over: "Vu en direct",
  inGame: "Ouvert dans le jeu",
  noMoment: "Rien ne s’est encore passé",
  goesToMoment: "Un clic amène aussi le jeu, un peu avant",
  opensToMove: "Ouvre le replay dans le jeu pour aller à chaque moment",
  liveNote: "En match, le jeu ne permet pas de revenir en arrière",
  matchNote: "Fait sans replay, avec ce que le jeu a dit pendant le match",
  partial: "Le reste de ce replay est illisible, sans doute depuis une mise à jour du jeu",
  cursor: "Endroit dans le match",
  mapTime: "Partie du match",
  wholeMatch: "Tout le match",
  untilCursor: "Jusqu’au curseur",
  lastSeconds: "30 dernières secondes",
  mapLiveNote:
    "Chaque point est une touche. Le jeu ne donne pas la position du ballon entre deux touches.",
  netsReplayNote: "Pour un arrêt, le repère montre où le ballon allait entrer.",
  netsLiveNote: "Pour un arrêt, le repère montre où le ballon a été touché.",
  ball: "Ballon",
  everyone: "Toutes les touches",
  possessionOfField: "Possession du terrain",
  frontNotes: {
    full: "Plus la couleur est forte, plus cette équipe a de chances d’avoir un ballon joué à cet endroit. Sur la ligne, c’est à égalité.",
    light: "Autour des joueurs, chaque endroit revient à l’équipe qui peut y être la première. Loin d’eux, à celle qui défend ce côté.",
  },
  showMoves: "Trajectoire et vitesses",
  showMovesNote: "Tirets : où va le ballon en deux secondes si personne ne le touche. Flèches : le chemin de chaque joueur en une demi-seconde.",
  lightField: "Possession du terrain allégée",
  lightFieldNote: "Moins de calcul pour ce PC. Le boost, la hauteur et la trajectoire du ballon ne comptent pas, et la couleur ne s’efface plus là où les équipes sont à égalité.",
  heatNote: "Plus la couleur est marquée, plus le temps passé à cet endroit est long. Les joueurs sont à leur place à l’instant du curseur.",
  goalOf: (team) => `Cage : ${team}`,
  whatToSee: "Ce que montre le terrain",
  field: "Le terrain vu de dessus, avec la cage bleue à gauche",
  loading: "Lecture du replay",
  noReplay: "Aucun replay ici. Le jeu ne garde que ceux que tu enregistres.",
  noResult: "Aucun replay ne porte ce nom.",
  nothing: "Rien à montrer pour l’instant",
  nothingText: "Choisis un replay, ou lance un match.",
  unreadable: "Ce replay est illisible",
  unreadableText: "Le fichier est abîmé, ou il n’est plus là.",
  offline: (pc) => `${pc} n’est pas connecté`,
  offlineText: "La page revient dès qu’il se connecte.",
  missing: (pc) => `Replays est absent ou pas à jour sur ${pc}`,
  missingText: "Ses replays ne se lisent que là-bas, avec la dernière version de ce plugin.",
  refused: (pc) => `${pc} ne partage pas encore ses replays`,
  refusedText: "Quelqu’un doit accepter sur ce PC, une seule fois.",
  commands: (pc) => `${pc} n’accepte pas les commandes d’ici`,
  asked: "Demande envoyée",
  askedText: (pc) => `Quelqu’un doit accepter sur ${pc}. La suite viendra toute seule.`,
  failed: (reason) => `Action impossible : ${reason}`,
  kinds: {
    goal: "But",
    save: "Arrêt",
    shot: "Tir",
    crossbar: "Barre",
    demolition: "Démolition",
    highlight: "Temps fort",
    kickoff: "Engagement",
    duel: "Duel",
    pass: "Passe",
  },
  epicSave: "Arrêt épique",
  tell({ kind, player, other, epic }) {
    const what = epic ? "Arrêt épique" : fr.kinds[kind];
    const by = player ? `${what} ${of(player)}` : what;
    if (!other) return by;
    const more = { goal: `, passe ${of(other)}`, save: ` sur un tir ${of(other)}` };
    if (kind === "demolition") return player ? `${player} a démoli ${other}` : `${other} a été démoli`;
    return by + (more[kind as "goal" | "save"] ?? "");
  },
  tellMoment({ event, before, after }) {
    const around = [["après", before], ["puis", after]] as const;
    return fr.tell(event) + around.map(([word, events]) => listed(word, events, fr.counts)).join("");
  },
  tellPlay({ kind, player, team, other }) {
    const who = player ?? "?";
    if (kind === "pass") return `Passe ${of(who)} à ${other ?? "?"}`;
    if (kind === "duel") {
      return team === null ? `Duel sans gagnant entre ${who} et ${other ?? "?"}` : `Duel gagné par ${who} contre ${other ?? "?"}`;
    }
    const outcome = team === null ? "Engagement disputé" : `Engagement pour les ${team === 0 ? "bleus" : "oranges"}`;
    return player ? `${outcome}, première touche ${of(player)}` : outcome;
  },
  counts: {
    goal: ["un but", "buts"],
    save: ["un arrêt", "arrêts"],
    shot: ["un tir", "tirs"],
    crossbar: ["une barre", "barres"],
    demolition: ["une démolition", "démolitions"],
    highlight: ["un temps fort", "temps forts"],
  },
  and: "et",
};

const asked = new URLSearchParams(location.search).get("language") ?? navigator.language;
export const language = asked.toLowerCase().startsWith("fr") ? "fr" : "en";
export const text = language === "fr" ? fr : en;

export function translatePage(): void {
  document.documentElement.lang = language;
  document.title = text.title;
  for (const element of document.querySelectorAll<HTMLElement>("[data-text]")) {
    const value = text[element.dataset.text as keyof typeof en];
    if (typeof value === "string") element.textContent = value;
  }
}

/** What to say, and whether asking the other PC would help. */
export function notice(shown: Shown): { title: string; text: string; ask: boolean } | null {
  const pc = shown.pc || text.otherPc;
  const { problem } = shown;
  if (problem === "offline") return { title: text.offline(pc), text: text.offlineText, ask: false };
  if (shown.asked && (problem === "missing" || problem === "refused")) {
    return { title: text.asked, text: text.askedText(pc), ask: false };
  }
  if (problem === "missing") return { title: text.missing(pc), text: text.missingText, ask: true };
  if (problem === "refused") return { title: text.refused(pc), text: text.refusedText, ask: true };
  if (problem) return { title: text.unreadable, text: text.unreadableText, ask: false };
  if (shown.loading) return { title: text.loading, text: shown.name ?? "", ask: false };
  if (!shown.analysis) return { title: text.nothing, text: text.nothingText, ask: false };
  return null;
}
