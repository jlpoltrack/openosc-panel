// The FreeHDS adapter: Owon's HDS25/242/272 handheld scopes on FreeHDS firmware (github.com/jlpoltrack/FreeHDS). It
// takes OpenOSC's commands under its own *IDN? (`FreeHDS,<model>,<serial>,<version>`) and USB IDs. One board record:
// a sister model differs in what the panel doesn't ask. Values from FreeHDS's source and docs.
import { DMM_FUNC_IDS, TRIG_TYPES, type Profile } from '../device';
import type { DecLacks } from '../decoder';
import { N_ } from '../i18n';
import { parseCaps, words } from './fields';
import { fwAtLeast } from './openosc';
import type { Caps, Link, Msg } from '.';

const msg = (text: string): Msg => ({ text });

// Its protocols (DEC:PROT): the others answer -224, so they aren't offered.
const DECODERS = ['UART', 'I2C', 'SPI', 'LIN', 'CAN', 'RS232', 'RS485', 'ONEWIRE', 'MODBUS', 'WS2812', 'IR', 'MDIO'];

// Decoder settings it has no command for (it finds the thresholds from the signal), and frames it refuses.
const DEC_LACKS: DecLacks = {
  order: true, rs232Thr: true, rs485Thr: true, canThr: true, thr1: true, thr2: true, hystMode: true, hyst: true,
  spiBits: true, spiWord: true, spiPause: true, spiPoint: true,
  bits: ['9'], par: ['MARK', 'SPAC'], stop: ['1.5'],
};

export function freehdsCaps(model: string, fw: string | undefined, capReply = ''): Caps {
  const data = words(parseCaps(capReply), 'DATA', ['PROF', 'SEGM'] as const);
  return {
    board: model,
    firmware: `FreeHDS ${fw ?? '?'}`,
    firmwareAsk: null,
    channels: 2,
    scope: {
      timebases: [
        5e-9, 10e-9, 20e-9, 50e-9, 100e-9, 200e-9, 500e-9,
        1e-6, 2e-6, 5e-6, 10e-6, 20e-6, 50e-6, 100e-6, 200e-6, 500e-6,
        1e-3, 2e-3, 5e-3, 10e-3, 20e-3, 50e-3, 100e-3, 200e-3, 500e-3,
        1, 2, 5, 10,
      ],
      xyMaxTb: 100e-3,
      rollTb: 0.1,
      vdivMv: [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000],
      fine: true, // TIM:VERN, CHANn:VERN
      probes: [1, 10, 100, 1000],
      depths: [8000], depthShared: false,
      coups: ['DC', 'AC', 'GND'],
      // Either edge is its own FPGA image's, which SEGM tells; stock's has none (-241).
      slopes: data.includes('SEGM') ? ['POS', 'NEG', 'RFAL'] : ['POS', 'NEG'], bothEdges: 'EITH',
      trigTypes: TRIG_TYPES.map((x) => x.id),
      interleave: false,
      interleaveNote: msg(N_('This scope interleaves CH1 alone by itself on fast timebases.')),
      frames: true,
      preview: true,
      grouped: true,
      mean: false, // WAV:POIN:MODE MEAN is there, the Display menu's REDUCTION row isn't
      view: true,
      swap: false,
      calibration: false,
    },
    gen: {
      // FPGA DDS: no half sines; the triangle came with 0.20.0. The square stays at 50 %, the pulse has the duty.
      maxHz: { SIN: 25e6, SQU: 10e6, TRI: fwAtLeast(fw, '0.20.0') ? 1e6 : 0, HALF: 0, POS: 0, RAMP: 1e6, PULS: 10e6 },
      minHz: 0.001,
      duty: { min: 1, max: 99, step: 1 },
      dutyShape: 'PULS',
      level: 'amp',
      amp: {
        min: 0.01, step: 0.01, unit: 'Vpp',
        note: msg(N_("Peak to peak at the load, from the scope's calibration: up to 5 V into High-Z, 2.5 V into 50 Ω (set on the scope).")),
      },
      restore: false,
      fixedLabel: null,
      fixedNote: null,
      ack: false,
      settleS: 0,
      halvesScope: false,
      sineByAmp: null,
      ampMax: { shapes: {}, rest: 5 },
      dacTopV: null, offset: null, program: false,
      arb: { minPts: 2, maxPts: 1024, maxRate: 20_000_000 }, // 20 MS/s keeps 2 points at the 10 MHz square limit
      arbNote: null,
    },
    dmm: { counts: 20000, prefix: true, nativeTc: true, valueText: true, loop: false, warn: true,
      funcs: DMM_FUNC_IDS.filter((x) => x !== 'LOOP' && x !== 'TEMP') }, // no thermocouple: CONF:TEMP answers -113
    // One USB session whatever the screen shows; SYST:PROF? from 0.20.0.
    session: { oneSession: true, par: false, prof: data.includes('PROF'), both: false },
    decoder: { setup: true, protocols: DECODERS, lacks: DEC_LACKS, irRc: true, crsfBaud: false },
    files: true,
    signal: true,
    buzzer: false,
    tone: false,
    commands: null,
    why: {
      shapes: msg(N_('This generator has no such shape')),
      cal: msg(N_('The scope calibrates itself: Self calibration in its own menu')),
    },
  };
}

// Without SYST:PROF? the screen says it (SYST:MODE?); null on the generator screen: the profile stays as it was.
export async function freehdsProfile(link: Link, c: Caps): Promise<Profile | null> {
  const r = await link.q(c.session.prof ? 'SYST:PROF?' : 'SYST:MODE?').catch(() => '');
  return /^(DS1052|SCOP)/i.test(r) ? 'DS1052' : /^(XDM1041|DMM)/i.test(r) ? 'XDM1041' : null;
}

export async function learnFreehds(link: Link, model: string, fw: string | undefined): Promise<Caps> {
  return freehdsCaps(model, fw, await link.q('SYST:CAP?').catch(() => ''));
}
