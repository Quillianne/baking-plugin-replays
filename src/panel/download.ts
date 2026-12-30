/** The part of the settings about the download, with its texts. */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, THIS_PC, type DownloadProblem, type DownloadState, type Inputs, type Shown } from "../contract.ts";
import { SIGN_IN } from "../download/page.ts";
import { create, find, option, update } from "./page.ts";
import { language } from "./text.ts";

const en = {
  title: "Automatic download",
  enable: "Get the replays of my last matches",
  note: "After you close the game, without saving them yourself. Your matches then have their analysis.",
  warning:
    "This is not an official access. It asks the servers as the game does, which the terms of Epic and Psyonix do not provide for: nobody can promise that it is without risk for your account. It may also stop working after an update of the game.",
  signIn: "Sign in to Epic",
  limitedNote: "This access only reaches the game. It ends after 8 hours without BakingCore, and you then sign in again.",
  code: (code: string) => `Check that the page of Epic shows the code ${code}. This goes on by itself then.`,
  cancel: "Cancel",
  lasting: "Stay signed in for longer",
  steps: ["Open the page of Epic and sign in. Your password never comes here.", "It then shows a few lines of text. Copy all of it.", "Paste it here at once: it only works for a few minutes, and once."],
  open: "Open the page of Epic",
  address: "If nothing opens, copy this address into your browser",
  paste: "What Epic shows",
  link: "Link my account",
  lastingNote: "This lasts a year, and starts again each time it is used, so you will rarely have to sign in again. But it gives the same access as the Epic launcher, far beyond the game: someone who steals it could use it for a long time. Your system keeps it locked on this PC, which does not stop a virus already there. Never show or send the text of Epic to anyone.",
  now: "Get them now",
  unlink: "Forget this account",
  working: "Looking for your last matches…",
  never: "Your account is linked. The first replays come soon.",
  last: (when: string, added: number) =>
    `Last time: ${when}, ${added === 0 ? "nothing new" : added === 1 ? "1 replay" : `${added} replays`}.`,
  files: (files: number, megabytes: number) => `${files} replays kept here, ${megabytes} MB`,
  limit: "Space for them, in MB",
  limitNote: "The oldest are removed above it. The replays that you saved in the game are never touched.",
  place: "Put the next ones in",
  places: { plugin: "The folder of the plugin", game: "The folder of the game" } satisfies Record<DownloadState["place"], string>,
  inGameNote: "They then show in the menus of the game too. Nothing is ever removed there, so its list grows with each match.",
  noGame: "The folder of the game was not found on this PC. They go to the one of the plugin until then.",
  keep: "Keep in the game",
  kept: "Kept in the game",
  almostFull: "The game only keeps your last 20 matches. Close it for a moment to get their replays before the first ones are gone.",
  problems: {
    playing: "Close Rocket League first: signing in from here could disconnect you.",
    signIn: "Epic asks you to sign in again.",
    code: "This did not work, or took too long. Start again to get a new code.",
    version: "The servers of the game refuse, often because it was just updated. This tries again later.",
    network: "The servers did not answer as expected. Try again in a moment.",
    oldApp: "This needs a more recent version of BakingCore.",
    noSecrets: "Your system cannot keep the access locked, so this stays off. On Linux, it needs a keyring such as GNOME Keyring or KWallet.",
  } satisfies Record<DownloadProblem, string>,
};

const fr: typeof en = {
  title: "Téléchargement automatique",
  enable: "Récupérer les replays de mes derniers matchs",
  note: "Quand tu fermes le jeu, sans avoir à les enregistrer. Tes matchs ont alors leur analyse.",
  warning:
    "Cet accès n’est pas officiel. Le plugin interroge les serveurs comme le fait le jeu, ce que les conditions d’Epic et de Psyonix ne prévoient pas : personne ne peut garantir que c’est sans risque pour ton compte. Il peut aussi cesser de marcher après une mise à jour du jeu.",
  signIn: "Me connecter à Epic",
  limitedNote: "Cet accès ne touche que le jeu. Il expire après 8 heures sans BakingCore, et il faut alors te reconnecter.",
  code: (code) => `Vérifie que la page d’Epic affiche le code ${code}. La suite se fait toute seule.`,
  cancel: "Annuler",
  lasting: "Rester connecté plus longtemps",
  steps: ["Ouvre la page d’Epic et connecte-toi. Ton mot de passe ne passe jamais par ici.", "Elle affiche ensuite quelques lignes de texte. Copie tout.", "Colle-les ici sans attendre : elles ne marchent que quelques minutes, et une seule fois."],
  open: "Ouvrir la page d’Epic",
  address: "Si rien ne s’ouvre, copie cette adresse dans ton navigateur",
  paste: "Ce qu’Epic affiche",
  link: "Relier mon compte",
  lastingNote: "Cet accès dure un an et repart pour un an à chaque utilisation : tu devras rarement te reconnecter. Mais il donne le même accès que le lanceur Epic, bien au-delà du jeu : si quelqu’un le vole, il pourrait s’en servir longtemps. Ton système le garde chiffré sur ce PC, ce qui n’arrête pas un virus déjà présent. Ne montre et n’envoie le texte d’Epic à personne.",
  now: "Récupérer maintenant",
  unlink: "Oublier ce compte",
  working: "Recherche de tes derniers matchs…",
  never: "Ton compte est relié. Les premiers replays arrivent bientôt.",
  last: (when, added) =>
    `Dernière fois : ${when}, ${added === 0 ? "rien de nouveau" : added === 1 ? "1 replay" : `${added} replays`}.`,
  files: (files, megabytes) => `${files} replays gardés ici, ${megabytes} Mo`,
  limit: "Place pour eux, en Mo",
  limitNote: "Au-delà, les plus anciens sont supprimés. Les replays que tu as enregistrés dans le jeu ne sont jamais touchés.",
  place: "Ranger les prochains dans",
  places: { plugin: "Le dossier du plugin", game: "Le dossier du jeu" },
  inGameNote: "Ils apparaissent alors aussi dans les menus du jeu. Rien n’y est jamais supprimé, donc sa liste s’allonge à chaque match.",
  noGame: "Le dossier du jeu est introuvable sur ce PC. En attendant, ils vont dans celui du plugin.",
  keep: "Garder dans le jeu",
  kept: "Gardé dans le jeu",
  almostFull: "Le jeu ne garde que tes 20 derniers matchs. Ferme-le un instant pour récupérer leurs replays avant que les premiers disparaissent.",
  problems: {
    playing: "Ferme d’abord Rocket League : une connexion depuis ici pourrait te déconnecter.",
    signIn: "Epic te demande de te reconnecter.",
    code: "La connexion n’a pas marché ou a pris trop de temps. Recommence pour avoir un nouveau code.",
    version: "Les serveurs du jeu refusent, souvent à cause d’une mise à jour récente. Le plugin réessaiera plus tard.",
    network: "Les serveurs n’ont pas répondu comme prévu. Réessaie dans un moment.",
    oldApp: "Il faut une version plus récente de BakingCore.",
    noSecrets: "Ton système ne peut pas garder l’accès chiffré, donc le téléchargement reste arrêté. Sous Linux, il faut un trousseau comme GNOME Keyring ou KWallet.",
  },
};
const text = language === "fr" ? fr : en;

/** Gives what to call when the page shows something else. */
export function followDownload(
  baking: Baking,
  call: <Name extends keyof Inputs>(name: Name, input: Inputs[Name]) => Promise<unknown>,
): (shown: Shown) => void {
  const section = find("download");
  const notice = find("download-notice");

  const button = (content: string, action: () => void, kind = "") => {
    const element = create("button", kind, content);
    element.type = "button";
    element.onclick = action;
    return element;
  };
  const soft = (content: string) => create("p", "soft small", content);
  const row = (...elements: HTMLElement[]) => {
    const element = create("div", "buttons");
    element.append(...elements);
    return element;
  };

  const toggle = (enabled: boolean) => {
    const label = create("label", "setting");
    const input = create("input");
    input.type = "checkbox";
    input.checked = enabled;
    input.onchange = () => void call("setDownload", { enabled: input.checked });
    const words = create("span");
    words.append(create("span", "", text.enable), create("span", "soft small", text.note));
    label.append(input, words);
    return label;
  };

  const pageOfEpic = (url: string) => {
    const page = create("a", "button main", text.open);
    page.href = url;
    page.target = "_blank";
    page.rel = "noreferrer";
    return page;
  };
  /** Not every app or system manages to open a browser. */
  const addressOfEpic = (url: string) => {
    const label = create("label", "soft small address", text.address);
    const address = create("input");
    address.readOnly = true;
    address.value = url;
    address.onfocus = () => address.select();
    label.append(address);
    return label;
  };

  const signIn = ({ invitation, working }: DownloadState): HTMLElement[] => {
    if (invitation) {
      const cancel = button(text.cancel, () => void call("unlinkDownload", null));
      return [create("p", "", text.code(invitation.code)), row(pageOfEpic(invitation.url), cancel), addressOfEpic(invitation.url)];
    }
    const limited = button(text.signIn, () => void call("linkDownload", {}), "main");
    const steps = create("ol");
    steps.append(...text.steps.map((step) => create("li", "", step)));
    // Hidden like a password: this page may be on a stream.
    const input = create("input");
    input.type = "password";
    input.autocomplete = "off";
    input.placeholder = text.paste;
    input.ariaLabel = text.paste;
    const link = button(text.link, () => {
      if (input.value) void call("linkDownload", { code: input.value });
      input.value = "";
    });
    limited.disabled = link.disabled = working;
    const lasting = create("details");
    lasting.append(
      create("summary", "", text.lasting),
      create("p", "warning small", text.lastingNote),
      steps,
      row(pageOfEpic(SIGN_IN)),
      addressOfEpic(SIGN_IN),
      row(input, link),
    );
    return [row(limited), soft(text.limitedNote), lasting];
  };

  const account = (state: DownloadState): HTMLElement[] => {
    const { linked, working, problem, lastAt, added } = state;
    if (!linked) return problem === "oldApp" || problem === "noSecrets" ? [] : signIn(state);
    const when = lastAt && new Date(lastAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
    const now = button(text.now, () => void call("downloadNow", null), "main");
    now.disabled = working;
    return [
      ...(working || !problem ? [soft(working ? text.working : when ? text.last(when, added ?? 0) : text.never)] : []),
      ...(problem === "signIn" ? signIn(state) : []),
      row(...(problem === "signIn" ? [] : [now]), button(text.unlink, () => void call("unlinkDownload", null))),
    ];
  };

  const folder = ({ place, hasGame }: DownloadState): HTMLElement[] => {
    const label = create("label", "row", text.place);
    const select = create("select");
    select.append(...Object.entries(text.places).map(([value, words]) => option(value, words)));
    select.value = place;
    select.onchange = () => void call("setDownload", { place: select.value as DownloadState["place"] });
    label.append(select);
    return [label, ...(place === "game" ? [soft(hasGame ? text.inGameNote : text.noGame)] : [])];
  };

  const room = ({ files, megabytes, limit }: DownloadState): HTMLElement[] => {
    const label = create("label", "row", text.limit);
    const input = create("input");
    input.type = "number";
    input.min = "100";
    input.max = "20000";
    input.step = "100";
    input.value = String(limit);
    input.onchange = () => void call("setDownload", { limit: Number(input.value) || limit });
    label.append(input);
    return [label, soft(`${text.files(files, megabytes)}. ${text.limitNote}`)];
  };

  baking.watch<DownloadState>(`${CONTRACT}/download`, (state) => {
    section.hidden = false;
    notice.hidden = !state.almostFull;
    notice.textContent = text.almostFull;
    update(section, state, () => [
      create("h2", "", text.title),
      toggle(state.enabled),
      ...(state.enabled
        ? [
            create("p", "warning small", text.warning),
            ...(state.problem ? [create("p", "bad", text.problems[state.problem])] : []),
            ...account(state),
            ...folder(state),
            ...(state.files > 0 || (state.linked && state.place === "plugin") ? room(state) : []),
          ]
        : []),
    ]);
  });

  const keep = find<HTMLButtonElement>("keep");
  let asked = "";
  return ({ kind, source, name }) => {
    // Only the PC that has the replay can move it.
    const now = kind === "replay" && source === THIS_PC && name !== null ? name : "";
    if (now === asked) return;
    asked = now;
    keep.hidden = true;
    if (now === "") return;
    keep.disabled = false;
    keep.textContent = text.keep;
    void call("canKeep", { name: now }).then((can) => {
      if (asked === now) keep.hidden = can !== true;
    });
    keep.onclick = async () => {
      keep.disabled = true;
      const done = await call("keepInGame", { name: now });
      if (asked !== now) return;
      keep.disabled = done === true;
      if (done === true) keep.textContent = text.kept;
    };
  };
}
