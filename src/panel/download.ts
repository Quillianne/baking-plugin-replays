/** The part of the settings about the download, with its texts. */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, type DownloadProblem, type DownloadState, type Inputs } from "../contract.ts";
import { create, find, update } from "./page.ts";
import { language } from "./text.ts";

const en = {
  title: "Automatic download",
  enable: "Get the replays of my last matches",
  note: "After you close the game, without saving them yourself. Your matches then have their analysis.",
  warning:
    "This is not an official access. It asks the servers as the game does, which the terms of Epic and Psyonix do not provide for: nobody can promise that it is without risk for your account. It may also stop working after an update of the game.",
  link: "Sign in to Epic",
  linkNote: "On the page of Epic: your password never comes here. The access is kept locked by your system.",
  open: "Open the page of Epic",
  code: (code: string) => `Check that it shows the code ${code}. This page goes on by itself then.`,
  cancel: "Cancel",
  now: "Get them now",
  unlink: "Forget this account",
  working: "Looking for your last matches…",
  never: "Your account is linked. The first replays come soon.",
  last: (when: string, added: number) =>
    `Last time: ${when}, ${added === 0 ? "nothing new" : added === 1 ? "1 replay" : `${added} replays`}.`,
  files: (files: number, megabytes: number) => `${files} replays kept here, ${megabytes} MB`,
  limit: "Space for them, in MB",
  limitNote: "The oldest are removed above it. The replays that you saved in the game are never touched.",
  almostFull: "The game only keeps your last 20 matches. Close it for a moment to get their replays before the first ones are gone.",
  problems: {
    playing: "Close Rocket League first: signing in from here could disconnect you.",
    signIn: "Epic asks you to sign in again.",
    expired: "The code is no longer valid. Start again when you are ready.",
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
  link: "Me connecter à Epic",
  linkNote: "Sur la page d’Epic : ton mot de passe ne passe jamais par ici. L’accès est gardé chiffré par ton système.",
  open: "Ouvrir la page d’Epic",
  code: (code) => `Vérifie qu’elle affiche le code ${code}. La suite se fait toute seule.`,
  cancel: "Annuler",
  now: "Récupérer maintenant",
  unlink: "Oublier ce compte",
  working: "Recherche de tes derniers matchs…",
  never: "Ton compte est relié. Les premiers replays arrivent bientôt.",
  last: (when, added) =>
    `Dernière fois : ${when}, ${added === 0 ? "rien de nouveau" : added === 1 ? "1 replay" : `${added} replays`}.`,
  files: (files, megabytes) => `${files} replays gardés ici, ${megabytes} Mo`,
  limit: "Place pour eux, en Mo",
  limitNote: "Au-delà, les plus anciens sont supprimés. Les replays que tu as enregistrés dans le jeu ne sont jamais touchés.",
  almostFull: "Le jeu ne garde que tes 20 derniers matchs. Ferme-le un instant pour récupérer leurs replays avant que les premiers disparaissent.",
  problems: {
    playing: "Ferme d’abord Rocket League : une connexion depuis ici pourrait te déconnecter.",
    signIn: "Epic te demande de te reconnecter.",
    expired: "Le code n’est plus valable. Recommence quand tu es prêt.",
    version: "Les serveurs du jeu refusent, souvent à cause d’une mise à jour récente. Le plugin réessaiera plus tard.",
    network: "Les serveurs n’ont pas répondu comme prévu. Réessaie dans un moment.",
    oldApp: "Il faut une version plus récente de BakingCore.",
    noSecrets: "Ton système ne peut pas garder l’accès chiffré, donc le téléchargement reste arrêté. Sous Linux, il faut un trousseau comme GNOME Keyring ou KWallet.",
  },
};
const text = language === "fr" ? fr : en;

export function followDownload(
  baking: Baking,
  call: <Name extends keyof Inputs>(name: Name, input: Inputs[Name]) => Promise<unknown>,
): void {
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

  const account = ({ linked, invitation, working, problem, lastAt, added }: DownloadState): HTMLElement[] => {
    if (invitation) {
      const page = create("a", "button main", text.open);
      page.href = invitation.url;
      page.target = "_blank";
      page.rel = "noreferrer";
      return [create("p", "", text.code(invitation.code)), row(page, button(text.cancel, () => void call("unlinkDownload", null)))];
    }
    const signIn = button(text.link, () => void call("linkDownload", null), "main");
    if (!linked) return [row(signIn), soft(text.linkNote)];
    const when = lastAt && new Date(lastAt).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
    const now = button(text.now, () => void call("downloadNow", null), "main");
    now.disabled = working;
    return [
      ...(working || !problem ? [soft(working ? text.working : when ? text.last(when, added ?? 0) : text.never)] : []),
      row(problem === "signIn" ? signIn : now, button(text.unlink, () => void call("unlinkDownload", null))),
    ];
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
            ...(state.linked || state.files > 0 ? room(state) : []),
          ]
        : []),
    ]);
  });
}
