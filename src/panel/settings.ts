/** The page of settings, which the app shows among its own. */

import { connect } from "@bakingcore/sdk";
import { CONTRACT, type Settings } from "../contract.ts";
import { caller } from "./call.ts";
import { showDownloadSettings } from "./download.ts";
import { find } from "./page.ts";
import { text, translatePage } from "./text.ts";
import { showUploadSettings } from "./upload.ts";

translatePage();
const baking = await connect();
const call = caller(baking);

const startOnMe = find<HTMLInputElement>("start-on-me");
const viewOfMoment = find<HTMLInputElement>("view-of-moment");
startOnMe.onchange = () => void call("configure", { startOnMe: startOnMe.checked });
viewOfMoment.onchange = () => void call("configure", { viewOfMoment: viewOfMoment.checked });
baking.watch<Settings & { knowsMe: boolean }>(`${CONTRACT}/settings`, (settings) => {
  startOnMe.checked = settings.startOnMe;
  viewOfMoment.checked = settings.viewOfMoment;
  find("start-on-me-note").textContent = settings.knowsMe ? text.startOnMeNote : text.unknownMe;
});

showDownloadSettings(baking, call);
showUploadSettings(baking, call);
