# End-of-speech test clips

Six real recordings of people speaking (16 kHz mono, 16-bit WAV), used by `test/unit/turn.test.mjs`
and `test/turn-e2e.mjs`. Three end where the speaker had finished, and three stop mid-sentence.

| File | Said | Label |
| --- | --- | --- |
| finished-1.wav | "Line busy." | finished |
| finished-2.wav | "I need to find an estate planning lawyer." | finished |
| finished-3.wav | "My keyboard is typing the wrong characters." | finished |
| unfinished-1.wav | "The system shows an error…" | unfinished |
| unfinished-2.wav | "…using technology these days because it's way different…" | unfinished |
| unfinished-3.wav | "So how does…" | unfinished |

They come from the Smart Turn test set,
[pipecat-ai/smart-turn-data-v3.1-test](https://huggingface.co/datasets/pipecat-ai/smart-turn-data-v3.1-test)
(revision 22b4ec7), by Daily / Pipecat and the organisations that contributed audio, under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Rows used (id prefix and source):
039217d8 human_5, 034fab3e midcentury_1, 0187c333 midcentury_1, 018a6199 human_5, 02cf7371 midcentury_1,
028631a0 midcentury_1. They were converted from FLAC to WAV and are otherwise unchanged.
