// Renders the band's notes (music.js) off the main thread and posts each
// one back as it is ready; the page builds AudioBuffers from them.
import { renderNotes } from "./music.js";

for (const note of renderNotes()) self.postMessage(note, [note.data.buffer]);
self.postMessage({ done: true });
