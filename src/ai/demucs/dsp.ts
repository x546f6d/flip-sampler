// @ts-nocheck
// Vendored from demucs-js 1.0.0 (https://github.com/bakkot/demucs-js), MIT License, Copyright (c) 2014 Kevin Gibbons
// and contributors. A JavaScript port of Meta's Demucs (MIT). Unchanged except for import paths.
// Cached radix-2 Cooley-Tukey FFT plans (bit-reversal + twiddle tables per size)
const fftPlans = new Map();
function getFftPlan(n) {
    let plan = fftPlans.get(n);
    if (plan) return plan;
    if ((n & (n - 1)) !== 0) {
        throw new Error('FFT size must be power of 2');
    }
    const bits = Math.round(Math.log2(n));
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
        let r = 0;
        for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
        rev[i] = r;
    }
    const cos = new Float64Array(n >> 1);
    const sin = new Float64Array(n >> 1);
    for (let i = 0; i < (n >> 1); i++) {
        const a = (-2 * Math.PI * i) / n;
        cos[i] = Math.cos(a);
        sin[i] = Math.sin(a);
    }
    plan = { rev, cos, sin };
    fftPlans.set(n, plan);
    return plan;
}
function fftInPlace(real, imag, inverse) {
    const n = real.length;
    const { rev, cos, sin } = getFftPlan(n);
    for (let i = 0; i < n; i++) {
        const j = rev[i];
        if (j > i) {
            let t = real[i]; real[i] = real[j]; real[j] = t;
            t = imag[i]; imag[i] = imag[j]; imag[j] = t;
        }
    }
    const sign = inverse ? -1 : 1;
    for (let len = 2; len <= n; len <<= 1) {
        const halfLen = len >> 1;
        const step = n / len;
        for (let i = 0; i < n; i += len) {
            for (let j = 0, tw = 0; j < halfLen; j++, tw += step) {
                const k = i + j;
                const l = k + halfLen;
                const wr = cos[tw];
                const wi = sign * sin[tw];
                const rl = real[l], il = imag[l];
                const tr = wr * rl - wi * il;
                const ti = wr * il + wi * rl;
                real[l] = real[k] - tr;
                imag[l] = imag[k] - ti;
                real[k] += tr;
                imag[k] += ti;
            }
        }
    }
    if (inverse) {
        const inv = 1 / n;
        for (let i = 0; i < n; i++) {
            real[i] *= inv;
            imag[i] *= inv;
        }
    }
}
export function fft(realInput, imagInput = null) {
    const n = realInput.length;
    const real = new Float32Array(realInput);
    const imag = imagInput ? new Float32Array(imagInput) : new Float32Array(n);
    fftInPlace(real, imag, false);
    return { real, imag };
}
export function ifft(realInput, imagInput) {
    const real = new Float32Array(realInput);
    const imag = new Float32Array(imagInput);
    fftInPlace(real, imag, true);
    return { real, imag };
}
export function hannWindow(n) {
    const window = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / n));
    }
    return window;
}
/**
 * Pad array with reflect mode
 * Matches PyTorch's F.pad with mode='reflect'
 */
function padReflect(arr, padLeft, padRight) {
    const length = arr.length;
    const newLength = length + padLeft + padRight;
    const result = new Float32Array(newLength);
    // Copy original data
    for (let i = 0; i < length; i++) {
        result[padLeft + i] = arr[i];
    }
    // Reflect left
    for (let i = 0; i < padLeft; i++) {
        result[i] = arr[padLeft - i];
    }
    // Reflect right
    for (let i = 0; i < padRight; i++) {
        const dstIdx = padLeft + length + i;
        const srcIdx = padLeft + length - 2 - i;
        result[dstIdx] = result[srcIdx];
    }
    return result;
}
/**
 * Pad1d - matches Python's pad1d function
 */
export function pad1d(x, paddings, mode = 'constant') {
    const length = x.shape[x.shape.length - 1];
    const [paddingLeft, paddingRight] = paddings;
    let xData = x.data;
    let xShape = x.shape;
    let actualPaddingLeft = paddingLeft;
    let actualPaddingRight = paddingRight;
    // Handle reflect mode with small input
    if (mode === 'reflect') {
        const maxPad = Math.max(paddingLeft, paddingRight);
        if (length <= maxPad) {
            const extraPad = maxPad - length + 1;
            const extraPadRight = Math.min(paddingRight, extraPad);
            const extraPadLeft = extraPad - extraPadRight;
            // First pad with zeros
            const shape = [...xShape];
            shape[shape.length - 1] = length + extraPadLeft + extraPadRight;
            const totalSize = shape.reduce((a, b) => a * b, 1);
            const tempData = new Float32Array(totalSize);
            const outerSize = totalSize / shape[shape.length - 1];
            const newLength = shape[shape.length - 1];
            for (let i = 0; i < outerSize; i++) {
                for (let j = 0; j < length; j++) {
                    tempData[i * newLength + extraPadLeft + j] = xData[i * length + j];
                }
            }
            xData = tempData;
            xShape = shape;
            actualPaddingLeft = paddingLeft - extraPadLeft;
            actualPaddingRight = paddingRight - extraPadRight;
        }
    }
    const currentLength = xShape[xShape.length - 1];
    const shape = [...xShape];
    shape[shape.length - 1] = currentLength + actualPaddingLeft + actualPaddingRight;
    const totalSize = shape.reduce((a, b) => a * b, 1);
    const out = new Float32Array(totalSize);
    const outerSize = totalSize / shape[shape.length - 1];
    const outputLength = shape[shape.length - 1];
    for (let i = 0; i < outerSize; i++) {
        const srcOffset = i * currentLength;
        const dstOffset = i * outputLength;
        if (mode === 'constant') {
            // Copy data with zero padding
            for (let j = 0; j < currentLength; j++) {
                out[dstOffset + actualPaddingLeft + j] = xData[srcOffset + j];
            }
        }
        else if (mode === 'reflect') {
            // Extract slice for this outer dimension
            const slice = xData.slice(srcOffset, srcOffset + currentLength);
            const padded = padReflect(slice, actualPaddingLeft, actualPaddingRight);
            for (let j = 0; j < outputLength; j++) {
                out[dstOffset + j] = padded[j];
            }
        }
    }
    return { data: out, shape: shape };
}
/**
 * STFT - Short-Time Fourier Transform
 * Matches PyTorch's torch.stft behavior
 */
export function stft(x, nFft, hopLength, window, normalized = true, center = true, padMode = 'reflect') {
    // x is {data, shape} where shape is [batch, length]
    const [batch, length] = x.shape;
    let inputData = x.data;
    let inputLength = length;
    // Center padding
    if (center) {
        const pad = Math.floor(nFft / 2);
        const padded = pad1d(x, [pad, pad], padMode);
        inputData = padded.data;
        inputLength = padded.shape[padded.shape.length - 1];
    }
    // Calculate number of frames
    const numFrames = Math.floor((inputLength - nFft) / hopLength) + 1;
    const numFreqs = Math.floor(nFft / 2) + 1;
    // Output: [batch, freqs, frames] complex
    const realOut = new Float32Array(batch * numFreqs * numFrames);
    const imagOut = new Float32Array(batch * numFreqs * numFrames);
    // Normalization factor
    const norm = normalized ? 1.0 / Math.sqrt(nFft) : 1.0;
    const frameReal = new Float32Array(nFft);
    const frameImag = new Float32Array(nFft);
    for (let b = 0; b < batch; b++) {
        const bIn = b * inputLength;
        const bOut = b * numFreqs * numFrames;
        for (let frame = 0; frame < numFrames; frame++) {
            const frameStart = bIn + frame * hopLength;
            for (let i = 0; i < nFft; i++) {
                frameReal[i] = inputData[frameStart + i] * window[i] * norm;
                frameImag[i] = 0;
            }
            fftInPlace(frameReal, frameImag, false);
            for (let freq = 0; freq < numFreqs; freq++) {
                const outIdx = bOut + freq * numFrames + frame;
                realOut[outIdx] = frameReal[freq];
                imagOut[outIdx] = frameImag[freq];
            }
        }
    }
    return {
        real: { data: realOut, shape: [batch, numFreqs, numFrames] },
        imag: { data: imagOut, shape: [batch, numFreqs, numFrames] },
    };
}
export function spectro(x, nFft = 512, hopLength = null) {
    if (hopLength === null) {
        hopLength = Math.floor(nFft / 4);
    }
    // x has shape [..., length]
    const originalShape = x.shape;
    const length = originalShape[originalShape.length - 1];
    // Reshape to [batch, length]
    const otherSize = x.data.length / length;
    const reshapedX = {
        data: x.data,
        shape: [otherSize, length],
    };
    const window = hannWindow(nFft);
    const result = stft(reshapedX, nFft, hopLength, window, true, true, 'reflect');
    // Reshape back to [..., freqs, frames]
    const [batch, freqs, frames] = result.real.shape;
    const outputShape = [...originalShape.slice(0, -1), freqs, frames];
    return {
        real: { data: result.real.data, shape: outputShape },
        imag: { data: result.imag.data, shape: outputShape },
    };
}
export function spec(x) {
    const hl = 1024;
    // le = ceil(x.shape[-1] / hl)
    const lastDimLength = x.shape[x.shape.length - 1];
    const le = Math.ceil(lastDimLength / hl);
    // pad = hl // 2 * 3
    const pad = Math.floor(hl / 2) * 3;
    // Pad input
    const paddingRight = pad + le * hl - lastDimLength;
    const paddedX = pad1d(x, [pad, paddingRight], 'reflect');
    // Compute spectrogram
    const z = spectro(paddedX, 4096, hl);
    // Drop last frequency bin and slice time frames [2:2+le] in one pass
    const zShape = z.real.shape;
    const oldFreqs = zShape[zShape.length - 2];
    const newFreqs = oldFreqs - 1;
    const frames = zShape[zShape.length - 1];
    const outerSize = z.real.data.length / (oldFreqs * frames);
    const slicedShape = [...zShape];
    slicedShape[slicedShape.length - 2] = newFreqs;
    slicedShape[slicedShape.length - 1] = le;
    const slicedSize = outerSize * newFreqs * le;
    const slicedReal = new Float32Array(slicedSize);
    const slicedImag = new Float32Array(slicedSize);
    for (let i = 0; i < outerSize; i++) {
        const iIn = i * oldFreqs * frames;
        const iOut = i * newFreqs * le;
        for (let freq = 0; freq < newFreqs; freq++) {
            const srcStart = iIn + freq * frames + 2;
            const dstStart = iOut + freq * le;
            slicedReal.set(z.real.data.subarray(srcStart, srcStart + le), dstStart);
            slicedImag.set(z.imag.data.subarray(srcStart, srcStart + le), dstStart);
        }
    }
    return {
        real: { data: slicedReal, shape: slicedShape },
        imag: { data: slicedImag, shape: slicedShape },
    };
}
export function magnitude(z) {
    // z is complex with shape [B, C, Fr, T] -> [B, C*2, Fr, T]
    const [B, C, Fr, T] = z.real.shape;
    const plane = Fr * T;
    const outShape = [B, C * 2, Fr, T];
    const out = new Float32Array(B * C * 2 * plane);
    for (let b = 0; b < B; b++) {
        for (let c = 0; c < C; c++) {
            const srcStart = (b * C + c) * plane;
            const dstBase = (b * C * 2 + c * 2) * plane;
            out.set(z.real.data.subarray(srcStart, srcStart + plane), dstBase);
            out.set(z.imag.data.subarray(srcStart, srcStart + plane), dstBase + plane);
        }
    }
    return { data: out, shape: outShape };
}
/**
 * ISTFT - Inverse Short-Time Fourier Transform
 * Matches PyTorch's torch.istft behavior
 */
export function istft(z, nFft, hopLength, window, normalized = true, length = null, center = true) {
    // z is complex with shape [batch, freqs, frames]
    const [batch, freqs, numFrames] = z.real.shape;
    if (2 * freqs - 2 !== nFft) {
        throw new Error(`Expected freqs = nFft/2 + 1, got freqs=${freqs}, nFft=${nFft}`);
    }
    // Calculate output length
    let outputLength;
    if (length !== null) {
        outputLength = length;
    }
    else {
        outputLength = nFft + (numFrames - 1) * hopLength;
        // Account for center padding
        if (center) {
            outputLength -= nFft;
        }
    }
    // Initialize output (single windowSum plane shared across all batches)
    const output = new Float32Array(batch * outputLength);
    const windowSum = new Float32Array(outputLength);
    const fullReal = new Float32Array(nFft);
    const fullImag = new Float32Array(nFft);
    const norm = normalized ? Math.sqrt(nFft) : 1.0;
    const centerOff = center ? nFft / 2 : 0;
    for (let b = 0; b < batch; b++) {
        const bIn = b * freqs * numFrames;
        const bOut = b * outputLength;
        for (let frame = 0; frame < numFrames; frame++) {
            for (let freq = 0; freq < freqs; freq++) {
                const idx = bIn + freq * numFrames + frame;
                fullReal[freq] = z.real.data[idx];
                fullImag[freq] = z.imag.data[idx];
            }
            for (let freq = freqs; freq < nFft; freq++) {
                const mirrorFreq = nFft - freq;
                fullReal[freq] = fullReal[mirrorFreq];
                fullImag[freq] = -fullImag[mirrorFreq];
            }
            fftInPlace(fullReal, fullImag, true);
            const frameStart = frame * hopLength - centerOff;
            const iStart = Math.max(0, -frameStart);
            const iEnd = Math.min(nFft, outputLength - frameStart);
            for (let i = iStart; i < iEnd; i++) {
                const outputIdx = frameStart + i;
                output[bOut + outputIdx] += fullReal[i] * window[i] * norm;
                if (b === 0) windowSum[outputIdx] += window[i] * window[i];
            }
        }
    }
    // Normalize by window sum
    for (let i = 0; i < outputLength; i++) {
        const ws = windowSum[i];
        if (ws > 1e-8) {
            const inv = 1 / ws;
            for (let b = 0; b < batch; b++) output[b * outputLength + i] *= inv;
        }
    }
    return {
        data: output,
        shape: [batch, outputLength],
    };
}
export function ispectro(z, hopLength = null, length = null) {
    // z has shape [..., freqs, frames] with real and imag
    const originalShape = z.real.shape;
    const freqs = originalShape[originalShape.length - 2];
    const frames = originalShape[originalShape.length - 1];
    const nFft = 2 * freqs - 2;
    if (hopLength === null) {
        hopLength = Math.floor(nFft / 4);
    }
    // Reshape to [batch, freqs, frames]
    const otherSize = z.real.data.length / (freqs * frames);
    const reshapedZ = {
        real: { data: z.real.data, shape: [otherSize, freqs, frames] },
        imag: { data: z.imag.data, shape: [otherSize, freqs, frames] },
    };
    const window = hannWindow(nFft);
    const result = istft(reshapedZ, nFft, hopLength, window, true, length, true);
    // Reshape back to [..., length]
    const outputLength = result.shape[1];
    const outputShape = [...originalShape.slice(0, -2), outputLength];
    return {
        data: result.data,
        shape: outputShape,
    };
}
/**
 * Pad complex tensor on frequency or time dimensions
 */
function padComplex(z, padFreq, padTime) {
    const shape = z.real.shape;
    const ndim = shape.length;
    // padFreq is [left, right] for second-to-last dimension
    // padTime is [left, right] for last dimension
    const [padFreqLeft, padFreqRight] = padFreq;
    const [padTimeLeft, padTimeRight] = padTime;
    const oldFreqs = shape[ndim - 2];
    const oldFrames = shape[ndim - 1];
    const newFreqs = oldFreqs + padFreqLeft + padFreqRight;
    const newFrames = oldFrames + padTimeLeft + padTimeRight;
    const newShape = [...shape];
    newShape[ndim - 2] = newFreqs;
    newShape[ndim - 1] = newFrames;
    const totalSize = newShape.reduce((a, b) => a * b, 1);
    const newReal = new Float32Array(totalSize);
    const newImag = new Float32Array(totalSize);
    const outerSize = totalSize / (newFreqs * newFrames);
    for (let i = 0; i < outerSize; i++) {
        for (let freq = 0; freq < oldFreqs; freq++) {
            for (let frame = 0; frame < oldFrames; frame++) {
                const oldIdx = i * oldFreqs * oldFrames + freq * oldFrames + frame;
                const newIdx = i * newFreqs * newFrames + (freq + padFreqLeft) * newFrames + (frame + padTimeLeft);
                newReal[newIdx] = z.real.data[oldIdx];
                newImag[newIdx] = z.imag.data[oldIdx];
            }
        }
    }
    return {
        real: { data: newReal, shape: newShape },
        imag: { data: newImag, shape: newShape },
    };
}
export function ispec(z, length) {
    const hl = 1024;
    // Pad frequency by [0, 1] and time by [2, 2] in one pass
    const paddedZ = padComplex(z, [0, 1], [2, 2]);
    // Compute parameters
    const pad = Math.floor(hl / 2) * 3;
    const le = hl * Math.ceil(length / hl) + 2 * pad;
    // Inverse spectrogram
    const x = ispectro(paddedZ, hl, le);
    // Crop to desired length: x[..., pad: pad + length]
    const shape = x.shape;
    const lastDim = shape.length - 1;
    const totalLength = shape[lastDim];
    const newShape = [...shape];
    newShape[lastDim] = length;
    const totalSize = newShape.reduce((a, b) => a * b, 1);
    const newData = new Float32Array(totalSize);
    const outerSize = totalSize / length;
    for (let i = 0; i < outerSize; i++) {
        for (let j = 0; j < length; j++) {
            const oldIdx = i * totalLength + pad + j;
            const newIdx = i * length + j;
            newData[newIdx] = x.data[oldIdx];
        }
    }
    return { data: newData, shape: newShape };
}
