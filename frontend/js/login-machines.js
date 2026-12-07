/*
 * The machines drawn on the sign-in panel, one per visit: each time the page shows, a different one of the modalities
 * BECQ tests appears, never the one shown last time. Each is a line drawing in the same 520 × 330 room (floor at
 * y = 310) that goes through its own exam every 10 s (styles.css): positioning, the collimator light, the exposure and
 * the image on the detector.
 *
 * Shared class names drive the animation: x-arm (the part that moves into place; --lift says from how high), x-press
 * (a compression paddle), x-spin (a unit that sweeps round the head), x-field (the light field), x-beam (the exposure),
 * x-det (the detector that catches the image), x-led (the ready light), x-mark (the light on the table); d = fine detail.
 */

const FLOOR = '<path d="M6 310H514"/>';

/* A patient lying on their back, head and pillow at the right; dx, dy move them onto a table or bed. */
const lying = (dx, dy) => `<g transform="translate(${dx} ${dy})">
    <rect x="380" y="204" width="32" height="8" rx="4"/><circle cx="396" cy="195" r="9"/>
    <path d="M385 204c-3-11-11-16-25-16-20 0-40-1-56 2-12 3-22 4-36 4-18 0-30 2-44 4l-28 4c-6 0-9-4-11-8-2-3-6-2-6 2v20"/>
    <path class="d" d="M356 196c-24 2-52 4-78 5M304 190c-2 4-2 8 0 12"/></g>`;

/** Floor-mounted digital radiography: tube stand on its floor rail, table with the patient, wall stand. */
const FIXED = `${FLOOR}
  <rect x="20" y="302" width="316" height="6" rx="2"/>
  <path class="d" d="M36 305h6M76 305h6M116 305h6M156 305h6M196 305h6M236 305h6M276 305h6M316 305h6"/>
  <rect x="42" y="284" width="78" height="18" rx="4"/><circle cx="56" cy="302" r="3.5"/><circle cx="106" cy="302" r="3.5"/>
  <path class="d" d="M50 292h18M96 292h16"/>
  <rect x="66" y="16" width="26" height="268" rx="3"/><rect x="62" y="10" width="34" height="8" rx="2"/>
  <path class="d" d="M79 26v250M71 34v20M87 34v20"/>
  <g class="x-arm" style="--lift:-40px">
    <path class="x-cable" d="M214 70C204 46 130 50 96 96M286 70C300 40 150 40 84 96"/>
    <rect x="58" y="96" width="42" height="44" rx="5"/><path class="d" d="M64 106h30M64 130h30"/><path d="M100 112h6v12h-6"/>
    <rect x="104" y="108" width="70" height="16" rx="4"/><rect x="172" y="110" width="30" height="12" rx="3"/><path class="d" d="M110 116h58"/>
    <circle cx="206" cy="116" r="7"/><circle class="d" cx="206" cy="116" r="2.5"/>
    <path d="M214 70h-6v12h12V70zM286 70h-6v12h12V70z"/>
    <path d="M214 82h72a19 19 0 0 1 0 38h-72a19 19 0 0 1 0-38z"/>
    <path class="d" d="M218 84v34M282 84v34M226 84v34M274 84v34"/><rect class="d" x="238" y="92" width="26" height="14" rx="2"/>
    <rect x="228" y="120" width="44" height="38" rx="4"/><rect class="d" x="232" y="124" width="36" height="16" rx="2"/>
    <circle class="d" cx="238" cy="149" r="3.5"/><circle class="d" cx="262" cy="149" r="3.5"/><rect class="d" x="246" y="145" width="8" height="7" rx="1.5"/>
    <circle class="x-led" cx="264" cy="128" r="2"/>
    <path d="M228 132h-14v20h14"/><path class="d" d="M214 138h-3M214 146h-3"/>
    <path d="M238 158h24"/>
    <path class="x-field" d="M240 158 225 196h50l-15-38z"/>
    <path class="x-beam" d="M243 158 230 194M250 158v36M257 158l13 36"/>
  </g>
  ${lying(0, 0)}
  <rect x="146" y="212" width="276" height="10" rx="5"/><path class="x-mark" d="M226 217h48"/>
  <rect class="x-det" x="212" y="226" width="78" height="10" rx="2"/><path class="d" d="M290 231h8M220 229v4M228 229v4M236 229v4"/>
  <path d="M270 236h56l10 62h-76z"/><path class="d" d="M278 250h40M276 264h44M274 278h48"/>
  <rect x="244" y="298" width="108" height="6" rx="2"/><rect x="358" y="300" width="16" height="6" rx="2"/>
  <rect x="474" y="22" width="20" height="280" rx="3"/><rect x="462" y="302" width="44" height="6" rx="2"/>
  <path class="d" d="M484 34v256"/>
  <rect x="430" y="94" width="46" height="112" rx="6"/><rect x="436" y="102" width="34" height="96" rx="2"/>
  <rect class="d" x="441" y="120" width="9" height="11" rx="1"/><rect class="d" x="456" y="120" width="9" height="11" rx="1"/><rect class="d" x="448.5" y="146" width="9" height="11" rx="1"/>
  <path class="d" d="M441 186h24"/>
  <path d="M424 112v48M422 112h4M422 160h4"/>`;

/** Mobile (portable) radiography at the bedside: the cart with its monitor, column and arm over a patient in bed. */
const MOBILE = `${FLOOR}
  <rect x="236" y="198" width="254" height="12" rx="6"/><rect x="236" y="212" width="254" height="8" rx="2"/>
  <path d="M494 166v70M502 166v70M232 186v42"/><path class="d" d="M494 180h8M494 196h8"/>
  <path d="M250 220v78M476 220v78"/><circle cx="250" cy="302" r="5"/><circle cx="476" cy="302" r="5"/>
  <path class="d" d="M250 262h226"/>
  ${lying(66, -14)}
  <rect class="x-det" x="296" y="191" width="58" height="5" rx="1"/>
  <rect x="56" y="250" width="128" height="40" rx="8"/>
  <circle cx="80" cy="298" r="10"/><circle class="d" cx="80" cy="298" r="3"/><circle cx="160" cy="298" r="10"/><circle class="d" cx="160" cy="298" r="3"/>
  <rect x="68" y="160" width="104" height="90" rx="10"/><path class="d" d="M80 176h60M80 186h60"/>
  <rect class="d" x="146" y="198" width="18" height="44" rx="2"/>
  <path d="M68 214H48v-34"/><path class="d" d="M44 180h8"/>
  <rect x="82" y="118" width="64" height="40" rx="4"/><rect class="d" x="88" y="124" width="52" height="28" rx="2"/><path d="M114 158v2"/>
  <rect x="172" y="34" width="16" height="216" rx="3"/><path class="d" d="M180 44v196"/>
  <g class="x-arm" style="--lift:-34px">
    <path class="x-cable" d="M300 64C280 38 214 40 192 76"/>
    <rect x="164" y="74" width="32" height="30" rx="4"/>
    <rect x="196" y="82" width="66" height="12" rx="4"/><rect x="262" y="84" width="38" height="8" rx="3"/><path class="d" d="M202 88h54"/>
    <path d="M300 64h40a17 17 0 0 1 0 34h-40a17 17 0 0 1 0-34z"/><path class="d" d="M302 66v30M338 66v30"/>
    <rect x="302" y="98" width="36" height="28" rx="4"/><rect class="d" x="306" y="102" width="28" height="10" rx="2"/>
    <circle class="d" cx="311" cy="118" r="3"/><circle class="d" cx="329" cy="118" r="3"/>
    <circle class="x-led" cx="331" cy="104" r="1.8"/>
    <path d="M310 126h20"/>
    <path class="x-field" d="M312 126 298 176h44l-14-50z"/>
    <path class="x-beam" d="M315 126 304 174M320 126v48M325 126l11 48"/>
  </g>`;

/** A C-arm over an operating table: the cart on the left holds the C, tube below, flat detector above the patient. */
const C_ARM = `${FLOOR}
  <rect x="176" y="186" width="316" height="8" rx="3"/>
  <path d="M418 194h36l8 100h-52z"/><rect x="396" y="294" width="80" height="6" rx="2"/><path class="d" d="M424 214h24M422 244h28M420 272h32"/>
  ${lying(66, -26)}
  <rect x="48" y="258" width="130" height="36" rx="8"/>
  <circle cx="68" cy="300" r="8"/><circle cx="158" cy="300" r="8"/><path class="d" d="M60 270h40M60 280h40"/>
  <path d="M48 272H34v-30"/><path class="d" d="M30 242h8"/>
  <rect x="96" y="140" width="28" height="118" rx="4"/><path class="d" d="M110 150v100"/>
  <g class="x-arm" style="--lift:-20px">
    <rect x="124" y="174" width="104" height="16" rx="4"/><path class="d" d="M132 182h88"/>
    <rect x="224" y="168" width="20" height="28" rx="4"/>
    <path d="M330 92A90 90 0 0 0 330 272"/><path d="M330 106A76 76 0 0 0 330 258"/><path d="M330 92v14M330 258v14"/>
    <rect class="x-det" x="298" y="68" width="66" height="24" rx="6"/><path class="d" d="M306 80h50"/>
    <rect x="308" y="272" width="44" height="26" rx="5"/><path d="M318 272v-6h24v6"/><path class="d" d="M316 286h28"/>
    <circle class="x-led" cx="346" cy="278" r="1.8"/>
    <path class="x-field" d="M322 266 304 92h52l-18 174z"/>
    <path class="x-beam" d="M326 266 312 94M330 266V94M334 266l14-172"/>
  </g>`;

/** Mammography: the column and its gantry, tube head on top, paddle and breast support below, the patient standing. */
const MAMMOGRAPHY = `${FLOOR}
  <rect x="316" y="296" width="110" height="8" rx="2"/>
  <rect x="356" y="30" width="34" height="266" rx="6"/><path class="d" d="M373 42v240"/>
  <circle cx="160" cy="96" r="16"/><path class="d" d="M146 90c2-12 14-18 26-14"/>
  <path d="M148 112c-12 14-18 40-16 76l4 110"/>
  <path d="M172 110c4 18 10 42 20 66 10 6 24 10 36 18"/>
  <path d="M228 194c-10 10-26 12-40 10-4 26-6 60-4 94"/>
  <path class="d" d="M166 122c-6 30-6 60 0 88"/>
  <g class="x-arm" style="--lift:-16px">
    <rect x="316" y="56" width="40" height="196" rx="6"/><path class="d" d="M326 68v170"/>
    <path d="M316 56H212a12 12 0 0 0-12 12v24a12 12 0 0 0 12 12h104z"/>
    <path class="d" d="M222 66h80M222 94h80"/><circle class="d" cx="234" cy="80" r="6"/>
    <circle class="x-led" cx="306" cy="66" r="1.8"/>
    <rect class="d" x="320" y="132" width="8" height="40" rx="3"/>
    <rect class="x-det" x="206" y="214" width="110" height="14" rx="3"/><path class="d" d="M216 221h90"/>
    <path d="M316 228H222l-6 18h100"/>
    <g class="x-press"><rect x="208" y="176" width="108" height="6" rx="2"/><path class="d" d="M290 176v-8h26"/></g>
    <path class="x-field" d="M258 104 210 214h96l-38-110z"/>
    <path class="x-beam" d="M260 104 220 212M263 104v108M266 104l30 108"/>
  </g>`;

/** Dental panoramic (OPG): the column, the unit sweeping round the head (tube one side, sensor the other), the patient. */
const OPG = `${FLOOR}
  <rect x="330" y="302" width="64" height="6" rx="2"/>
  <rect x="348" y="20" width="28" height="282" rx="4"/><path class="d" d="M362 32v258"/>
  <rect class="d" x="352" y="110" width="20" height="30" rx="2"/>
  <rect x="226" y="36" width="122" height="18" rx="5"/><path class="d" d="M234 45h106"/>
  <rect x="232" y="54" width="16" height="42" rx="2"/>
  <path d="M348 180h-86v-6"/><rect x="236" y="168" width="30" height="8" rx="3"/>
  <path class="d" d="M348 202h-32v14"/>
  <circle cx="240" cy="148" r="18"/><path class="d" d="M258 144l5 4-5 3"/>
  <path d="M232 166v12c-20 4-34 14-38 34l-6 88"/><path d="M250 166v12c16 4 26 14 30 34l4 88"/>
  <path class="d" d="M282 214c12 0 24-2 34 2"/>
  <g class="x-spin">
    <rect x="160" y="96" width="160" height="12" rx="4"/>
    <rect x="160" y="108" width="28" height="72" rx="6"/><path class="d" d="M166 120h16M166 130h16"/><path d="M188 140v24"/>
    <rect class="x-det" x="292" y="108" width="28" height="72" rx="6"/><path class="d" d="M298 126v36"/>
    <circle class="x-led" cx="174" cy="114" r="1.8"/>
    <path class="x-field" d="M188 144h104v16H188z"/>
    <path class="x-beam" d="M188 148h104M188 152h104M188 156h104"/>
  </g>`;

/** [key, drawing] for each machine. */
export const MACHINES = [['fixed', FIXED], ['mobile', MOBILE], ['carm', C_ARM], ['mammo', MAMMOGRAPHY], ['opg', OPG]];

/**
 * A machine to show: any of `count` at random, except `last` (the one shown last time), so the same machine never
 * shows twice in a row. `rand` returns [0, 1).
 */
export function pickMachine(count, last, rand = Math.random) {
  if (count < 2) return 0;
  const skip = Number.isInteger(last) && last >= 0 && last < count;
  const i = Math.floor(rand() * (skip ? count - 1 : count));
  return skip && i >= last ? i + 1 : i;
}

/** The whole <svg> for machine i. */
export const machineSvg = (i) => `<svg class="lg-xray m-${MACHINES[i][0]}" viewBox="0 0 520 330" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MACHINES[i][1]}</svg>`;
