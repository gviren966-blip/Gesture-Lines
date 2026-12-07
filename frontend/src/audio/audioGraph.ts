import {
  buildSoftClipCurve,
  renderBodyImpulseResponse,
  renderRoomReverbImpulseResponse,
} from '@/audio/impulseResponses';
import { CONFIG } from '@/core/config';

const HPF_HZ = 45;
const HPF_Q = 0.707;
const EQ_MID_HZ = 300;
const EQ_MID_DB = -2;
const EQ_MID_Q = 1.0;
const EQ_HIGH_SHELF_HZ = 6000;
const EQ_HIGH_SHELF_DB = 2;
const COMPRESSOR_KNEE_DB = 12;
const COMPRESSOR_ATTACK_S = 0.005;
const COMPRESSOR_RELEASE_S = 0.18;
const LIMITER_KNEE_DB = 0;
const LIMITER_ATTACK_S = 0.001;
const LIMITER_RELEASE_S = 0.08;

/** Managed Web Audio master mix bus from voice/drone inputs to destination and recorder tap. */
export interface MasterAudioGraph {
  readonly voiceBus: GainNode;
  readonly droneDuckGain: GainNode;
  readonly sfxMuteGain: GainNode;
  readonly bodyWetGain: GainNode;
  readonly reverbWetGain: GainNode;
  readonly limiter: DynamicsCompressorNode;
  readonly masterGain: GainNode;
  readonly dispose: () => void;
}

function makeMonoBuffer(ctx: AudioContext, samples: Float32Array): AudioBuffer {
  const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate);
  buf.getChannelData(0).set(samples);
  return buf;
}

function makeStereoBuffer(ctx: AudioContext, left: Float32Array, right: Float32Array): AudioBuffer {
  const buf = ctx.createBuffer(2, left.length, ctx.sampleRate);
  buf.getChannelData(0).set(left);
  buf.getChannelData(1).set(right);
  return buf;
}

/**
 * Construct the acoustic mix graph:
 * voiceBus / droneDuckGain -> 45 Hz HPF -> parallel body convolver -> EQ (-2 dB @ 300 Hz, +2 dB @ 6 kHz)
 * -> parallel reverb (18 ms pre-delay + 12 ms Haas widening + 2.2 s early-reflection/LP-tail IR)
 * -> Compressor (-18 dB, 3:1, 5/180 ms) -> tanh soft clip -> Limiter -> masterGain -> destination.
 */
export function buildMasterAudioGraph(
  ctx: AudioContext,
  volume: number,
  bodyMix: number,
  reverbMix: number,
): MasterAudioGraph {
  const nodes: AudioNode[] = [];
  const track = <T extends AudioNode>(node: T): T => {
    nodes.push(node);
    return node;
  };

  const voiceBus = track(ctx.createGain());
  const droneDuckGain = track(ctx.createGain());
  const sfxMuteGain = track(ctx.createGain());
  const bodyDryGain = track(ctx.createGain());
  const bodyWetGain = track(ctx.createGain());
  const bodyMerge = track(ctx.createGain());
  const reverbDryGain = track(ctx.createGain());
  const reverbWetGain = track(ctx.createGain());
  const postMix = track(ctx.createGain());
  const masterGain = track(ctx.createGain());

  bodyWetGain.gain.value = bodyMix;
  reverbWetGain.gain.value = reverbMix;
  masterGain.gain.value = volume;

  const bodyConvolver = track(ctx.createConvolver());
  bodyConvolver.buffer = makeMonoBuffer(ctx, renderBodyImpulseResponse(ctx.sampleRate));

  const reverbConvolver = track(ctx.createConvolver());
  const [irL, irR] = renderRoomReverbImpulseResponse(ctx.sampleRate, CONFIG.audio.reverbSeconds);
  reverbConvolver.buffer = makeStereoBuffer(ctx, irL, irR);

  // Stage 1: 45 Hz HPF removes rumble mud before body & room processing.
  let preBody: AudioNode = voiceBus;
  voiceBus.connect(sfxMuteGain);
  droneDuckGain.connect(sfxMuteGain);
  preBody = sfxMuteGain;

  if (typeof ctx.createBiquadFilter === 'function') {
    const hpf = track(ctx.createBiquadFilter());
    hpf.type = 'highpass';
    hpf.frequency.value = HPF_HZ;
    hpf.Q.value = HPF_Q;
    sfxMuteGain.connect(hpf);
    preBody = hpf;
  }

  // Stage 2: Parallel 4-resonance body ConvolverNode.
  preBody.connect(bodyDryGain);
  bodyDryGain.connect(bodyMerge);
  preBody.connect(bodyConvolver);
  bodyConvolver.connect(bodyWetGain);
  bodyWetGain.connect(bodyMerge);

  // Stage 3: Tone-shaping EQ (-2 dB @ 300 Hz, +2 dB @ 6 kHz high shelf).
  let postEq: AudioNode = bodyMerge;
  if (typeof ctx.createBiquadFilter === 'function') {
    const midCut = track(ctx.createBiquadFilter());
    midCut.type = 'peaking';
    midCut.frequency.value = EQ_MID_HZ;
    midCut.Q.value = EQ_MID_Q;
    midCut.gain.value = EQ_MID_DB;

    const highShelf = track(ctx.createBiquadFilter());
    highShelf.type = 'highshelf';
    highShelf.frequency.value = EQ_HIGH_SHELF_HZ;
    highShelf.gain.value = EQ_HIGH_SHELF_DB;

    bodyMerge.connect(midCut);
    midCut.connect(highShelf);
    postEq = highShelf;
  }

  // Stage 4: Parallel room reverb with 18 ms pre-delay and 12 ms Haas stereo widening.
  postEq.connect(reverbDryGain);
  reverbDryGain.connect(postMix);

  let reverbInput: AudioNode = postEq;
  if (
    typeof ctx.createChannelSplitter === 'function' &&
    typeof ctx.createChannelMerger === 'function' &&
    typeof ctx.createDelay === 'function'
  ) {
    const splitter = track(ctx.createChannelSplitter(2));
    const merger = track(ctx.createChannelMerger(2));
    const preMs = CONFIG.audio.reverbPreDelayMs / CONFIG.smoothing.msPerSecond;
    const haasMs = CONFIG.audio.reverbHaasMs / CONFIG.smoothing.msPerSecond;
    const delayL = track(ctx.createDelay(0.2));
    const delayR = track(ctx.createDelay(0.2));
    delayL.delayTime.value = preMs;
    delayR.delayTime.value = preMs + haasMs;

    postEq.connect(splitter);
    splitter.connect(delayL, 0);
    splitter.connect(delayR, 1);
    delayL.connect(merger, 0, 0);
    delayR.connect(merger, 0, 1);
    reverbInput = merger;
  } else if (typeof ctx.createDelay === 'function') {
    const preDelay = track(ctx.createDelay(0.2));
    preDelay.delayTime.value = CONFIG.audio.reverbPreDelayMs / CONFIG.smoothing.msPerSecond;
    postEq.connect(preDelay);
    reverbInput = preDelay;
  }

  reverbInput.connect(reverbConvolver);
  reverbConvolver.connect(reverbWetGain);
  reverbWetGain.connect(postMix);

  // Stage 5: Bus compressor (-18 dB, 3:1, 5/180 ms) -> tanh soft clip -> brickwall limiter -> master.
  const compressor = track(ctx.createDynamicsCompressor());
  compressor.threshold.value = CONFIG.audio.compressorThresholdDb;
  compressor.knee.value = COMPRESSOR_KNEE_DB;
  compressor.ratio.value = CONFIG.audio.compressorRatio;
  compressor.attack.value = COMPRESSOR_ATTACK_S;
  compressor.release.value = COMPRESSOR_RELEASE_S;
  postMix.connect(compressor);

  let preLimiter: AudioNode = compressor;
  if (typeof ctx.createWaveShaper === 'function') {
    const softClip = track(ctx.createWaveShaper());
    softClip.curve = buildSoftClipCurve();
    softClip.oversample = '2x';
    compressor.connect(softClip);
    preLimiter = softClip;
  }

  const limiter = track(ctx.createDynamicsCompressor());
  limiter.threshold.value = CONFIG.audio.limiterThresholdDb;
  limiter.knee.value = LIMITER_KNEE_DB;
  limiter.ratio.value = CONFIG.audio.limiterRatio;
  limiter.attack.value = LIMITER_ATTACK_S;
  limiter.release.value = LIMITER_RELEASE_S;

  preLimiter.connect(limiter);
  limiter.connect(masterGain);
  masterGain.connect(ctx.destination);

  return {
    voiceBus,
    droneDuckGain,
    sfxMuteGain,
    bodyWetGain,
    reverbWetGain,
    limiter,
    masterGain,
    dispose: () => {
      for (const node of nodes) {
        node.disconnect();
      }
    },
  };
}
