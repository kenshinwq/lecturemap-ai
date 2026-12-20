import { experiment } from "./experiment.js";

self.onmessage = ({ data }) => self.postMessage(experiment(data));
