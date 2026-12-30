/**
 * The bar that another plugin puts at the top. One at a time: the user chooses,
 * and a plugin that comes later never takes the place of this choice.
 */

import type { Baking, ExtensionEntry } from "@bakingcore/sdk";
import { CONTRACT, type Toolbar } from "../contract.ts";
import { find, option } from "./page.ts";
import { language } from "./text.ts";

type Mount = (given: {
  host: HTMLElement;
  baking: Pick<Baking, "call" | "watch">;
  language: string;
}) => void | (() => void);

const KEY = "toolbar";

export async function showToolbar(baking: Baking): Promise<void> {
  let chosen = await baking.storage.get<string>(KEY);
  let entries: ExtensionEntry<Toolbar>[] = [];
  let shown = "";
  let remove: (() => void) | void;
  const choice = find<HTMLSelectElement>("toolbars");
  const idOf = ({ plugin, entry }: ExtensionEntry<Toolbar>) => `${plugin}/${entry.id}`;

  const show = async () => {
    const current = entries.find((entry) => idOf(entry) === chosen) ?? entries[0];
    find("toolbar").hidden = !current;
    choice.hidden = entries.length < 2;
    choice.replaceChildren(
      ...entries.map((entry) => {
        const { title } = entry.entry;
        const name = typeof title === "string" ? title : (title[language] ?? title.en);
        return option(idOf(entry), name);
      }),
    );
    if (current) choice.value = idOf(current);
    const address = current ? current.baseUrl + current.entry.module : "";
    if (address === shown) return;
    shown = address;
    remove?.();
    remove = undefined;
    // A new element, in case the last bar still holds the other one.
    const host = document.createElement("div");
    host.id = "bar";
    find("bar").replaceWith(host);
    if (!current) return;
    const plugin = current.plugin;
    try {
      const module = (await import(address)) as { default: Mount };
      if (shown !== address) return;
      remove = module.default({
        host,
        language,
        baking: {
          call: (item, input, options) => baking.call(item, input, { ...options, for: plugin }),
          watch: (item, listener) => baking.watch(item, listener, { for: plugin }),
        },
      });
    } catch (error) {
      baking.log.error(`the bar of ${plugin} failed: ${String(error)}`);
      find("toolbar").hidden = true;
    }
  };

  choice.onchange = () => {
    chosen = choice.value;
    void baking.storage.set(KEY, chosen);
    void show();
  };
  baking.extensions<Toolbar>(`${CONTRACT}/toolbars`, (next) => {
    entries = next;
    void show();
  });
}
