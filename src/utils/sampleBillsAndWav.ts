/**
 * Browser helpers for encoding 16kHz mono PCM to WAV (for BHASHINI ASR / Gemini Audio)
 * and generating realistic sample Indian retail paper bills on HTML5 Canvas for instant OCR testing.
 */

export interface SamplePaperBill {
  id: string;
  label: string;
  regionLabel: string;
  header: string;
  dateLine: string;
  customerLine: string;
  lines: string[];
  totalLine: string;
  footerLine: string;
  paperTint: string;
}

export const SAMPLE_PAPER_BILLS: SamplePaperBill[] = [
  {
    id: 'hindi-khata',
    label: 'Hindi Khata Slip',
    regionLabel: 'Devanagari · Udhaar',
    header: 'श्री गणेश किराना स्टोर (कोथरूड)',
    dateLine: 'दिनांक: आज शाम · खाता पर्ची',
    customerLine: 'ग्राहक: रमेश शर्मा (खाता उधार)',
    lines: [
      '1. आशीर्वाद आटा (10kg) × 1 बैग   = ₹380',
      '2. फॉर्च्यून तेल (1L) × 2 पैकेट   = ₹310',
      '3. तूर दाल (1kg) × 1 किलो        = ₹168',
    ],
    totalLine: 'कुल उधार: ₹858 (UDHAAR)',
    footerLine: 'अगले सप्ताह UPI से भुगतान',
    paperTint: '#fffdf7',
  },
  {
    id: 'tamil-bill',
    label: 'Tamil Grocery Bill',
    regionLabel: 'Tamil · UPI',
    header: 'ஸ்ரீ கணேஷ் கிரானா ஸ்டோர்',
    dateLine: 'தேதி: இன்று · ரசீது',
    customerLine: 'வாடிக்கையாளர்: லட்சுமி நாராயணன்',
    lines: [
      '1. இந்தியா கேட் பாஸ்மதி அரிசி (5kg) × 1  = ₹540',
      '2. அமுல் வெண்ணெய் (500g) × 1            = ₹275',
    ],
    totalLine: 'மொத்தம்: ₹815 (UPI Paid)',
    footerLine: 'நன்றி! மீண்டும் வருக',
    paperTint: '#fafcf9',
  },
  {
    id: 'marathi-khata',
    label: 'Marathi Counter Note',
    regionLabel: 'Marathi · Cash',
    header: 'श्री गणेश किराणा व सुपरमार्ट',
    dateLine: 'तारीख: आज · काउंटर पावती',
    customerLine: 'ग्राहक: प्रिया देशमुख',
    lines: [
      '1. टाटा टी गोल्ड (500g) × 1 पॅक     = ₹276',
      '2. सर्फ एक्सेल (1kg) × 2 पॅक        = ₹270',
    ],
    totalLine: 'एकूण रक्कम: ₹546 (रोख / Cash)',
    footerLine: 'धन्यवाद!',
    paperTint: '#fdfbf6',
  },
];

/**
 * Renders a crisp, realistic paper bill image on an offscreen HTML5 Canvas
 * so shopkeepers and testers can run live multimodal OCR without searching for a photo.
 */
export function renderSampleBillDataUrl(bill: SamplePaperBill): string {
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Warm paper background with subtle ruled ledger lines
  ctx.fillStyle = bill.paperTint;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let y = 84; y < canvas.height - 20; y += 34) {
    ctx.beginPath();
    ctx.moveTo(28, y);
    ctx.lineTo(canvas.width - 28, y);
    ctx.stroke();
  }

  // Outer receipt border
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);

  // Header
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 24px sans-serif';
  ctx.fillText(bill.header, 36, 56);

  ctx.fillStyle = '#475569';
  ctx.font = '15px sans-serif';
  ctx.fillText(bill.dateLine, 36, 82);

  // Customer line
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(bill.customerLine, 36, 126);

  // Line items
  ctx.fillStyle = '#0f172a';
  ctx.font = '18px monospace';
  bill.lines.forEach((line, idx) => {
    ctx.fillText(line, 36, 174 + idx * 42);
  });

  // Divider before total
  const totalY = 324;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(36, totalY - 26);
  ctx.lineTo(canvas.width - 36, totalY - 26);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 21px sans-serif';
  ctx.fillText(bill.totalLine, 36, totalY + 6);

  ctx.fillStyle = '#475569';
  ctx.font = '15px sans-serif';
  ctx.fillText(bill.footerLine, 36, totalY + 46);

  return canvas.toDataURL('image/png');
}

/**
 * Encodes Float32Array PCM samples (16kHz mono) into a standard 16-bit PCM WAV Base64 string.
 */
export function encodeFloat32ToWavBase64(samples: Float32Array, sampleRate = 16000): string {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return btoa(binary);
}

/**
 * Generates a synthetic counter speech waveform (with realistic shop rumble + voiced pitch)
 * so users without a microphone can inspect real DSP VAD, Denoiser, and F0 Gender analysis.
 */
export function generateDemoVoicePcm(pitchHz: number, durationSec = 2.4, sampleRate = 16000): Float32Array {
  const total = Math.round(durationSec * sampleRate);
  const pcm = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const fanHum = Math.sin(2 * Math.PI * 58 * t) * 0.014 + Math.sin(2 * Math.PI * 116 * t) * 0.006;
    const activeWindow = (t >= 0.35 && t <= 1.15) || (t >= 1.35 && t <= 2.05);
    const envelope = activeWindow ? 0.22 * (0.75 + 0.25 * Math.sin(2 * Math.PI * 3.5 * t)) : 0;
    const voiced =
      activeWindow
        ? envelope *
          (Math.sin(2 * Math.PI * pitchHz * t) +
            0.35 * Math.sin(2 * Math.PI * pitchHz * 2 * t) +
            0.15 * Math.sin(2 * Math.PI * pitchHz * 3 * t))
        : 0;
    pcm[i] = Math.max(-1, Math.min(1, fanHum + voiced));
  }
  return pcm;
}

/**
 * Downsamples a PCM signal into N normalized bar heights (0..1) for crisp SVG waveform rendering.
 */
export function downsampleWaveformBars(samples: Float32Array, barCount = 48): number[] {
  if (samples.length === 0) return Array.from({ length: barCount }, () => 0.05);
  const step = Math.max(1, Math.floor(samples.length / barCount));
  const bars: number[] = [];
  for (let b = 0; b < barCount; b++) {
    const start = b * step;
    const end = Math.min(samples.length, start + step);
    let peak = 0;
    for (let i = start; i < end; i++) {
      const v = Math.abs(samples[i]);
      if (v > peak) peak = v;
    }
    bars.push(Math.min(1, Math.max(0.06, peak * 2.4)));
  }
  return bars;
}
