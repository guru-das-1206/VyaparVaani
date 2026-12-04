import test from 'node:test';
import assert from 'node:assert/strict';
import {
  base64ToInt16,
  computeRmsLevel,
  float32ToInt16Pcm,
  int16PcmToFloat32,
  int16ToBase64,
} from './audioPcm';

test('float32 <-> int16 <-> base64 round-trip preserves PCM waveform within 16-bit precision', () => {
  const input = new Float32Array([-1, -0.5, 0, 0.25, 0.5, 1]);
  const int16 = float32ToInt16Pcm(input);
  const b64 = int16ToBase64(int16);
  const decodedInt16 = base64ToInt16(b64);
  const decodedFloat = int16PcmToFloat32(decodedInt16);

  assert.equal(decodedFloat.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decodedFloat[i] - input[i]) < 0.001, `mismatch at index ${i}`);
  }
});

test('computeRmsLevel returns 0 for silence and bounded positive value for signal', () => {
  assert.equal(computeRmsLevel(new Float32Array([0, 0, 0, 0])), 0);
  const rms = computeRmsLevel(new Float32Array([0.5, -0.5, 0.5, -0.5]));
  assert.ok(Math.abs(rms - 0.5) < 0.0001);
});
