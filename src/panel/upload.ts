/** The part of the pages about the upload: its settings, and a button for the replay shown. */

import type { Baking } from "@bakingcore/sdk";
import { CONTRACT, THIS_PC, type Shown, type UploadProblem, type UploadState } from "../contract.ts";
import type { Call } from "./call.ts";
import { create, find, option, update } from "./page.ts";
import { language } from "./text.ts";

const KEY_PAGE = "https://ballchasing.com/upload";

const en = {
  title: "Upload to Ballchasing from this computer",
  enable: "Send my new replays to ballchasing.com",
  note: "Those that you save, and those of the automatic download. A button on the page also sends an older one.",
  names: "A replay holds the names of all its players.",
  visibility: "Who sees them on the site",
  visibilities: { private: "Only me", unlisted: "Those who have the link", public: "Everyone" } satisfies Record<UploadState["visibility"], string>,
  getKey: "The site needs a key: sign in there, and create one on its upload page.",
  open: "Open ballchasing.com",
  key: "Your key",
  save: "Save the key",
  forget: "Forget the key",
  send: "Send to Ballchasing",
  sending: "Sending…",
  see: "See on Ballchasing",
  problems: {
    key: "The site refuses this key. Check it, or create another.",
    notTaken: "The site refused the last replay.",
    network: "The site did not answer as expected. This tries again in a few minutes.",
    oldApp: "This needs a more recent version of BakingCore.",
    noSecrets: "Your system cannot keep the key locked, so nothing is sent. On Linux, it needs a keyring such as GNOME Keyring or KWallet.",
  } satisfies Record<UploadProblem, string>,
};

const fr: typeof en = {
  title: "Envoi vers Ballchasing depuis cet ordinateur",
  enable: "Envoyer mes nouveaux replays sur ballchasing.com",
  note: "Ceux que tu enregistres et ceux du téléchargement automatique. Un bouton de la page envoie aussi un replay plus ancien.",
  names: "Un replay contient le nom de tous ses joueurs.",
  visibility: "Qui les voit sur le site",
  visibilities: { private: "Moi seulement", unlisted: "Ceux qui ont le lien", public: "Tout le monde" },
  getKey: "Le site demande une clé : connecte-toi là-bas et crée-la sur sa page d’envoi.",
  open: "Ouvrir ballchasing.com",
  key: "Ta clé",
  save: "Enregistrer la clé",
  forget: "Oublier la clé",
  send: "Envoyer sur Ballchasing",
  sending: "Envoi…",
  see: "Voir sur Ballchasing",
  problems: {
    key: "Le site refuse cette clé. Vérifie-la ou crée-en une autre.",
    notTaken: "Le site a refusé le dernier replay.",
    network: "Le site n’a pas répondu comme prévu. Nouvel essai dans quelques minutes.",
    oldApp: "Il faut une version plus récente de BakingCore.",
    noSecrets: "Ton système ne peut pas garder la clé chiffrée, donc rien n’est envoyé. Sous Linux, il faut un trousseau comme GNOME Keyring ou KWallet.",
  },
};
const text = language === "fr" ? fr : en;

/** Gives what to call when the page shows something else. */
export function followUpload(baking: Baking, call: Call): (shown: Shown) => void {
  const button = find<HTMLButtonElement>("send");
  const link = find<HTMLAnchorElement>("sent");
  let state: UploadState | null = null;
  let shown: Shown | null = null;

  const showButton = () => {
    // Only the PC that has the replay can send it.
    const name = shown?.kind === "replay" && shown.source === THIS_PC ? shown.name : null;
    const url = name === null ? undefined : state?.links[name];
    const isReady = name !== null && state !== null && state.enabled && state.hasKey;
    link.hidden = !url;
    if (url) link.href = url;
    link.textContent = text.see;
    button.hidden = !isReady || url !== undefined;
    button.disabled = state?.sending != null;
    button.textContent = name !== null && state?.sending === name ? text.sending : text.send;
    button.onclick = () => {
      if (name !== null) void call("upload", { name });
    };
  };

  baking.watch<UploadState>(`${CONTRACT}/upload`, (next) => {
    state = next;
    showButton();
  });

  return (next) => {
    shown = next;
    showButton();
  };
}

export function showUploadSettings(baking: Baking, call: Call): void {
  const section = find("upload");

  const toggle = (enabled: boolean) => {
    const label = create("label", "setting");
    const input = create("input");
    input.type = "checkbox";
    input.checked = enabled;
    input.onchange = () => void call("setUpload", { enabled: input.checked });
    const words = create("span");
    words.append(create("span", "", text.enable), create("span", "soft small", text.note));
    label.append(input, words);
    return label;
  };

  const audience = (visibility: UploadState["visibility"]) => {
    const label = create("label", "row", text.visibility);
    const select = create("select");
    select.append(...Object.entries(text.visibilities).map(([value, words]) => option(value, words)));
    select.value = visibility;
    select.onchange = () => void call("setUpload", { visibility: select.value as UploadState["visibility"] });
    label.append(select);
    return label;
  };

  const key = (hasKey: boolean): HTMLElement[] => {
    const row = create("div", "buttons");
    if (hasKey) {
      const forget = create("button", "", text.forget);
      forget.onclick = () => void call("setUpload", { key: "" });
      row.append(forget);
      return [row];
    }
    const page = create("a", "button", text.open);
    page.href = KEY_PAGE;
    page.target = "_blank";
    page.rel = "noreferrer";
    // Hidden like a password: this page may be on a stream.
    const input = create("input");
    input.type = "password";
    input.autocomplete = "off";
    input.placeholder = input.ariaLabel = text.key;
    const save = create("button", "main", text.save);
    save.onclick = () => {
      if (input.value.trim()) void call("setUpload", { key: input.value });
      input.value = "";
    };
    const first = create("div", "buttons");
    first.append(page);
    row.append(input, save);
    return [create("p", "", text.getKey), first, row];
  };

  baking.watch<UploadState>(`${CONTRACT}/upload`, ({ enabled, hasKey, visibility, problem }) => {
    section.hidden = false;
    update(section, { enabled, hasKey, visibility, problem }, () => [
      create("h2", "", text.title),
      toggle(enabled),
      ...(enabled
        ? [
            ...(problem ? [create("p", "bad", text.problems[problem])] : []),
            ...(problem === "oldApp" || problem === "noSecrets" ? [] : key(hasKey)),
            audience(visibility),
            create("p", "soft small", text.names),
          ]
        : []),
    ]);
  });
}
