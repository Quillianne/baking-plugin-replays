/** The words of the page, in the language of the app. */

import type { Happening, Kind, Shown } from "../contract.ts";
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
  analysis: "Analysis",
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
  statistics: "Statistics of the players",
  player: "Player",
  points: "Score",
  goals: "Goals",
  assists: "Assists",
  saves: "Saves",
  shots: "Shots",
  boost: "Boost used",
  speed: "Speed (km/h)",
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
  mapReplay: "Where it was played",
  mapLive: "Where the ball was touched",
  cursor: "Place in the match",
  mapOf: "On the map",
  mapTime: "Part of the match",
  wholeMatch: "Whole match",
  untilCursor: "Up to the cursor",
  lastSeconds: "Last 30 seconds",
  bothTeams: "Both teams",
  contested: "As much as each other",
  littleTime: "Little time",
  muchTime: "Much time",
  bothNote: "The stronger the color, the more that team was there than the other. Hardly anyone went where it is empty.",
  mapLiveNote: "Each dot is a touch. The game does not tell where the ball is between two touches.",
  netsReplayNote: "For a save, the mark shows where the ball was going in.",
  netsLiveNote: "For a save, the mark shows where the ball was touched.",
  ball: "Ball",
  everyone: "Both teams",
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
  missing: (pc: string) => `Replays is missing on ${pc}`,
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
  } satisfies Record<Kind, string>,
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

const fr: typeof en = {
  analysis: "Analyse",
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
  statistics: "Statistiques des joueurs",
  player: "Joueur",
  points: "Score",
  goals: "Buts",
  assists: "Passes",
  saves: "Arrêts",
  shots: "Tirs",
  boost: "Boost utilisé",
  speed: "Vitesse (km/h)",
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
    `Une équipe contrôle le ballon quand elle a un joueur à moins de 10 mètres environ, nettement plus près que l’autre équipe. Neutre : disputé ${contested}, libre ${free}.`,
  estimateNote:
    "En direct, la possession et la place du ballon sont des estimations, d’après les touches.",
  playingNote: "Quand tu joues, le jeu cache le boost et la vitesse de l’autre équipe.",
  settings: "Réglages",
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
  mapReplay: "Où ça s’est joué",
  mapLive: "Où le ballon a été touché",
  cursor: "Endroit dans le match",
  mapOf: "Sur la carte",
  mapTime: "Partie du match",
  wholeMatch: "Tout le match",
  untilCursor: "Jusqu’au curseur",
  lastSeconds: "30 dernières secondes",
  bothTeams: "Les deux équipes",
  contested: "Autant l’une que l’autre",
  littleTime: "Peu de temps",
  muchTime: "Beaucoup de temps",
  bothNote: "Plus la couleur est forte, plus cette équipe y était davantage que l’autre. Un endroit vide n’a presque pas servi.",
  mapLiveNote:
    "Chaque point est une touche. Le jeu ne donne pas la position du ballon entre deux touches.",
  netsReplayNote: "Pour un arrêt, le repère montre où le ballon allait entrer.",
  netsLiveNote: "Pour un arrêt, le repère montre où le ballon a été touché.",
  ball: "Ballon",
  everyone: "Les deux équipes",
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
  missing: (pc) => `Replays manque sur ${pc}`,
  missingText: "Ses replays ne se lisent que là-bas, avec la dernière version de ce plugin.",
  refused: (pc) => `${pc} ne partage pas encore ses replays`,
  refusedText: "Quelqu’un doit accepter sur ce PC, une seule fois.",
  commands: (pc) => `${pc} n’accepte pas les commandes d’ici`,
  asked: "Demande envoyée",
  askedText: (pc) => `Quelqu’un doit accepter sur ${pc}. La suite viendra toute seule.`,
  failed: (reason) => `Action impossible : ${reason}`,
  kinds: {
    goal: "But",
    save: "Arrêt",
    shot: "Tir",
    crossbar: "Barre",
    demolition: "Démolition",
    highlight: "Temps fort",
  },
  epicSave: "Arrêt épique",
  tell({ kind, player, other, epic }) {
    const what = epic ? "Arrêt épique" : fr.kinds[kind];
    const by = player ? `${what} de ${player}` : what;
    if (!other) return by;
    const more = { goal: `, passe de ${other}`, save: ` sur un tir de ${other}` };
    if (kind === "demolition") return player ? `${player} a démoli ${other}` : `${other} a été démoli`;
    return by + (more[kind as "goal" | "save"] ?? "");
  },
  tellMoment({ event, before, after }) {
    const around = [["après", before], ["puis", after]] as const;
    return fr.tell(event) + around.map(([word, events]) => listed(word, events, fr.counts)).join("");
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
  document.title = text.analysis;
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
