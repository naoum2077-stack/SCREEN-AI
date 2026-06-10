const matrixCanvas = document.getElementById('matrix-canvas');
const matrixCtx = matrixCanvas.getContext('2d');
const chartInput = document.getElementById('chart-input');
const uploadZone = document.getElementById('upload-zone');
const chartCanvas = document.getElementById('chart-canvas');
const chartCtx = chartCanvas.getContext('2d', { willReadFrequently: true });
const emptyState = document.getElementById('empty-state');
const analyzeBtn = document.getElementById('analyze-btn');
const debugStrip = document.getElementById('debug-strip');

let loadedImage = null;
let loadedFileName = '';
let detectedTimeframe = 'AUTO';
let matrixDrops = [];

function resizeMatrix() {
    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    matrixCanvas.style.width = `${width}px`;
    matrixCanvas.style.height = `${height}px`;
    matrixCanvas.width = Math.floor(width * dpr);
    matrixCanvas.height = Math.floor(height * dpr);
    matrixCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const columns = Math.ceil(width / 16);
    matrixDrops = Array.from({ length: columns }, (_, index) => matrixDrops[index] || Math.random() * height / 16);
}

function drawMatrix() {
    matrixCtx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    matrixCtx.fillRect(0, 0, window.innerWidth, window.innerHeight);
    matrixCtx.fillStyle = '#00ff41';
    matrixCtx.font = '16px Consolas';
    for (let i = 0; i < matrixDrops.length; i++) {
        const char = '01POWERBOTSCREENAI'[Math.floor(Math.random() * 18)];
        matrixCtx.fillText(char, i * 16, matrixDrops[i] * 16);
        if (matrixDrops[i] * 16 > window.innerHeight && Math.random() > 0.975) matrixDrops[i] = 0;
        matrixDrops[i]++;
    }
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function mean(values) {
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

function stdev(values) {
    if (values.length < 2) return 0;
    const avg = mean(values);
    return Math.sqrt(mean(values.map(value => (value - avg) ** 2)));
}

function median(values) {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function loadImageFile(file) {
    if (!file) return;
    loadedFileName = file.name || '';
    const reader = new FileReader();
    reader.onload = () => {
        const img = new Image();
        img.onload = () => {
            loadedImage = img;
            drawImageToCanvas(img);
            detectedTimeframe = inferTimeframe([], chartCanvas.width, loadedFileName);
            setWaitingResult('Image loaded. Press ANALYZE SCREEN.');
        };
        img.src = reader.result;
    };
    reader.readAsDataURL(file);
}

function drawImageToCanvas(img) {
    const maxWidth = 1200;
    const scale = Math.min(1, maxWidth / img.width);
    chartCanvas.width = Math.max(320, Math.floor(img.width * scale));
    chartCanvas.height = Math.max(220, Math.floor(img.height * scale));
    chartCtx.clearRect(0, 0, chartCanvas.width, chartCanvas.height);
    chartCtx.drawImage(img, 0, 0, chartCanvas.width, chartCanvas.height);
    emptyState.classList.add('hidden');
}

function pixelAt(data, width, x, y) {
    const idx = (y * width + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
}

function classifyPixel(r, g, b) {
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const brightness = (r + g + b) / 3;
    if (brightness < 34) return 'bg';
    if (g > r * 1.18 && g > b * 1.1 && g > 70) return 'bull';
    if (r > g * 1.16 && r > b * 1.05 && r > 80) return 'bear';
    if (r > 160 && g > 140 && b < 90) return 'bear';
    if (brightness > 172 && max - min < 55) return 'neutral';
    return 'other';
}

function colorStrength(r, g, b) {
    const brightness = (r + g + b) / 3;
    const bull = Math.max(0, g - Math.max(r, b) * 0.82);
    const bear = Math.max(0, Math.max(r, (r + g) * 0.55) - Math.max(g, b) * 0.78);
    const neutral = brightness > 155 ? 12 : 0;
    return { bull, bear, neutral };
}

function cropChartArea(width, height) {
    return {
        left: Math.floor(width * 0.04),
        right: Math.floor(width * 0.92),
        top: Math.floor(height * 0.06),
        bottom: Math.floor(height * 0.94),
    };
}

function detectCandles() {
    const width = chartCanvas.width;
    const height = chartCanvas.height;
    const image = chartCtx.getImageData(0, 0, width, height);
    const data = image.data;
    const crop = cropChartArea(width, height);
    const columns = [];

    for (let x = crop.left; x < crop.right; x++) {
        let bull = 0;
        let bear = 0;
        let neutral = 0;
        let bullPower = 0;
        let bearPower = 0;
        let minY = crop.bottom;
        let maxY = crop.top;
        for (let y = crop.top; y < crop.bottom; y++) {
            const [r, g, b] = pixelAt(data, width, x, y);
            const cls = classifyPixel(r, g, b);
            const strength = colorStrength(r, g, b);
            if (cls === 'bull' || cls === 'bear' || cls === 'neutral') {
                if (cls === 'bull') bull++;
                if (cls === 'bear') bear++;
                if (cls === 'neutral') neutral++;
                bullPower += strength.bull;
                bearPower += strength.bear;
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);
            }
        }
        const total = bull + bear + neutral;
        columns.push({ x, total, bull, bear, neutral, bullPower, bearPower, minY, maxY });
    }

    const threshold = Math.max(3, median(columns.map(c => c.total).filter(Boolean)) * 0.38);
    const groups = [];
    let active = [];
    for (const col of columns) {
        if (col.total >= threshold) {
            active.push(col);
        } else if (active.length) {
            if (active.length >= 2) groups.push(active);
            active = [];
        }
    }
    if (active.length >= 2) groups.push(active);

    return groups
        .map(group => {
            const bull = group.reduce((sum, c) => sum + c.bull, 0);
            const bear = group.reduce((sum, c) => sum + c.bear, 0);
            const neutral = group.reduce((sum, c) => sum + c.neutral, 0);
            const bullPower = group.reduce((sum, c) => sum + c.bullPower, 0);
            const bearPower = group.reduce((sum, c) => sum + c.bearPower, 0);
            const top = Math.min(...group.map(c => c.minY));
            const bottom = Math.max(...group.map(c => c.maxY));
            const x = Math.round(mean(group.map(c => c.x)));
            const left = Math.min(...group.map(c => c.x));
            const right = Math.max(...group.map(c => c.x));
            const heightPx = bottom - top + 1;
            const colorScore = bullPower - bearPower + (bull - bear) * 4;
            const direction = colorScore >= 0 ? 'bull' : 'bear';
            const bodyTop = direction === 'bull'
                ? Math.round(top + heightPx * 0.34)
                : Math.round(top + heightPx * 0.14);
            const bodyBottom = direction === 'bull'
                ? Math.round(bottom - heightPx * 0.14)
                : Math.round(bottom - heightPx * 0.34);
            const body = Math.max(1, bodyBottom - bodyTop);
            const upperWick = Math.max(0, bodyTop - top);
            const lowerWick = Math.max(0, bottom - bodyBottom);
            const colorConfidence = Math.abs(colorScore) / Math.max(1, bullPower + bearPower + neutral * 10);
            return {
                x,
                left,
                right,
                top,
                bottom,
                bodyTop,
                bodyBottom,
                body,
                upperWick,
                lowerWick,
                height: heightPx,
                bull,
                bear,
                neutral,
                bullPower,
                bearPower,
                colorConfidence,
                direction,
            };
        })
        .filter(c => c.height >= Math.max(8, height * 0.018) && c.colorConfidence > 0.015)
        .sort((a, b) => a.x - b.x);
}

function detectPriceAxis() {
    const width = chartCanvas.width;
    const height = chartCanvas.height;
    const image = chartCtx.getImageData(0, 0, width, height);
    const data = image.data;
    const crop = cropChartArea(width, height);
    const rightStart = Math.floor(width * 0.72);
    const rightEnd = Math.min(width - 1, Math.floor(width * 0.985));
    const rows = [];

    for (let y = crop.top; y < crop.bottom; y++) {
        let cyan = 0;
        let yellow = 0;
        let bright = 0;
        let colored = 0;
        for (let x = rightStart; x < rightEnd; x++) {
            const [r, g, b] = pixelAt(data, width, x, y);
            const brightness = (r + g + b) / 3;
            const isCyan = b > 105 && g > 95 && r < 130;
            const isYellow = r > 135 && g > 115 && b < 95;
            const isBright = brightness > 145 && Math.max(r, g, b) - Math.min(r, g, b) < 80;
            if (isCyan) cyan++;
            if (isYellow) yellow++;
            if (isBright) bright++;
            if (isCyan || isYellow || isBright) colored++;
        }
        rows.push({ y, cyan, yellow, bright, colored });
    }

    const lineThreshold = Math.max(16, (rightEnd - rightStart) * 0.20);
    const candidates = rows
        .filter(row => row.cyan > lineThreshold || row.yellow > lineThreshold || row.colored > lineThreshold * 1.25)
        .map(row => ({
            y: row.y,
            score: row.cyan * 1.6 + row.yellow * 1.35 + row.bright * 0.55 + row.colored * 0.4,
            type: row.cyan >= row.yellow ? 'CYAN' : 'YELLOW',
        }))
        .sort((a, b) => b.score - a.score);

    let currentY = candidates[0]?.y || null;
    let source = candidates[0]?.type || 'NONE';
    if (currentY == null) {
        const labelStart = Math.floor(width * 0.88);
        const labelRows = [];
        for (let y = crop.top; y < crop.bottom; y++) {
            let labelPixels = 0;
            for (let x = labelStart; x < width - 2; x++) {
                const [r, g, b] = pixelAt(data, width, x, y);
                if ((b > 115 && g > 90 && r < 140) || (r > 130 && g > 130 && b > 130)) labelPixels++;
            }
            if (labelPixels > 4) labelRows.push({ y, labelPixels });
        }
        if (labelRows.length) {
            currentY = Math.round(mean(labelRows.sort((a, b) => b.labelPixels - a.labelPixels).slice(0, 8).map(row => row.y)));
            source = 'LABEL';
        }
    }

    if (currentY == null) {
        return {
            detected: false,
            y: null,
            zone: 'UNKNOWN',
            position: 0.5,
            quality: 0,
            source,
        };
    }

    const position = clamp((currentY - crop.top) / Math.max(1, crop.bottom - crop.top), 0, 1);
    const zone = position >= 0.70 ? 'LOW' : position <= 0.30 ? 'HIGH' : 'MID';
    const quality = clamp((candidates[0]?.score || 18) / Math.max(18, rightEnd - rightStart) * 100, 0, 100);
    return {
        detected: true,
        y: currentY,
        zone,
        position,
        quality: Math.round(quality),
        source,
    };
}

function inferTimeframe(candles, width, fileName = '') {
    const name = String(fileName || '').toLowerCase();
    const direct = [
        [/(\b|_|\-)(5s|s5)(\b|_|\-)/, '5S'],
        [/(\b|_|\-)(10s|s10)(\b|_|\-)/, '10S'],
        [/(\b|_|\-)(15s|s15)(\b|_|\-)/, '15S'],
        [/(\b|_|\-)(30s|s30)(\b|_|\-)/, '30S'],
        [/(\b|_|\-)(1m|m1)(\b|_|\-)/, '1M'],
        [/(\b|_|\-)(2m|m2)(\b|_|\-)/, '2M'],
        [/(\b|_|\-)(3m|m3)(\b|_|\-)/, '3M'],
        [/(\b|_|\-)(5m|m5)(\b|_|\-)/, '5M'],
        [/(\b|_|\-)(15m|m15)(\b|_|\-)/, '15M'],
    ];
    for (const [regex, label] of direct) {
        if (regex.test(name)) return label;
    }
    if (!candles || candles.length < 8) return 'AUTO';

    const xs = candles.map(c => c.x).sort((a, b) => a - b);
    const gaps = [];
    for (let i = 1; i < xs.length; i++) {
        const gap = xs[i] - xs[i - 1];
        if (gap > 1) gaps.push(gap);
    }
    const avgGap = mean(gaps) || 0;
    const visible = candles.length;
    const density = visible / Math.max(1, width / 100);

    if (avgGap <= 9 || density >= 7.2) return '5S-15S';
    if (avgGap <= 14 || density >= 5.2) return '30S';
    if (avgGap <= 22 || density >= 3.4) return '1M';
    if (avgGap <= 32 || density >= 2.3) return '2M-3M';
    if (avgGap <= 48 || density >= 1.5) return '5M';
    return '15M+';
}

function analyzeCandles(candles, priceAxis = null) {
    if (candles.length < 10) {
        return {
            direction: 'WAIT',
            strength: 0,
            trend: '--',
            timeframe: detectedTimeframe,
            reason: 'الصورة غير واضحة أو عدد الشموع المكتشفة قليل. ارفع صورة شارت أوضح قبل نهاية الشمعة.',
            engines: [],
        };
    }

    const last = candles[candles.length - 1];
    const prev = candles[candles.length - 2] || last;
    const recent = candles.slice(-24);
    const previous = candles.slice(-10, -1);
    const yValues = recent.map(c => (c.top + c.bottom) / 2);
    const firstY = mean(yValues.slice(0, Math.max(2, Math.floor(yValues.length / 3))));
    const lastY = mean(yValues.slice(-Math.max(2, Math.floor(yValues.length / 3))));
    const trendSlope = firstY - lastY;
    const noise = stdev(yValues);
    const trendLimit = Math.max(7, noise * 0.34);
    const trend = trendSlope > trendLimit ? 'UP' : trendSlope < -trendLimit ? 'DOWN' : 'RANGE';
    const bullCount = recent.filter(c => c.direction === 'bull').length;
    const bearCount = recent.length - bullCount;
    const avgHeight = mean(recent.map(c => c.height));
    const avgBody = mean(recent.map(c => c.body));
    const lastPower = last.height / Math.max(1, avgHeight);
    const lastBodyPower = last.body / Math.max(1, avgBody);
    const supportY = Math.max(...recent.slice(0, -1).map(c => c.bottom));
    const resistanceY = Math.min(...recent.slice(0, -1).map(c => c.top));
    const lastMid = (last.top + last.bottom) / 2;
    const rangeHeight = Math.max(1, supportY - resistanceY);
    const rangePos = clamp((lastMid - resistanceY) / rangeHeight, 0, 1);
    const nearResistance = rangePos <= 0.28;
    const nearSupport = rangePos >= 0.72;
    const momentum = previous.length ? previous.reduce((sum, c) => sum + (c.direction === 'bull' ? 1 : -1), 0) : 0;
    const lastCenters = previous.map(c => (c.top + c.bottom) / 2);
    const priorFirst = mean(lastCenters.slice(0, Math.max(2, Math.floor(lastCenters.length / 2))));
    const priorLast = mean(lastCenters.slice(-Math.max(2, Math.floor(lastCenters.length / 2))));
    const visualDrop = priorLast - priorFirst;
    const visualRise = priorFirst - priorLast;
    const quality = clamp(mean(recent.map(c => c.colorConfidence)) * 110 + Math.min(22, candles.length * 0.7), 0, 100);
    const upperReject = last.upperWick / Math.max(1, last.height);
    const lowerReject = last.lowerWick / Math.max(1, last.height);
    const engulfBull = last.direction === 'bull' && prev.direction === 'bear' && last.body > prev.body * 1.08;
    const engulfBear = last.direction === 'bear' && prev.direction === 'bull' && last.body > prev.body * 1.08;
    const downImpulseIntoSupport = nearSupport && (trend === 'DOWN' || visualDrop > avgHeight * 0.8 || momentum <= -3);
    const upImpulseIntoResistance = nearResistance && (trend === 'UP' || visualRise > avgHeight * 0.8 || momentum >= 3);
    const supportRejection = nearSupport && (lowerReject > 0.24 || last.direction === 'bull' || prev.direction === 'bear');
    const resistanceRejection = nearResistance && (upperReject > 0.24 || last.direction === 'bear' || prev.direction === 'bull');
    const exhaustionUp = downImpulseIntoSupport && supportRejection;
    const exhaustionDown = upImpulseIntoResistance && resistanceRejection;
    const breakoutUp = last.top < resistanceY - rangeHeight * 0.04 && last.direction === 'bull' && lastBodyPower > 0.9;
    const breakoutDown = last.bottom > supportY + rangeHeight * 0.04 && last.direction === 'bear' && lastBodyPower > 0.9;
    const previousTouchesSupport = recent.slice(0, -3).filter(c => Math.abs(c.bottom - supportY) <= rangeHeight * 0.10).length;
    const previousTouchesResistance = recent.slice(0, -3).filter(c => Math.abs(c.top - resistanceY) <= rangeHeight * 0.10).length;
    const doubleBottom = nearSupport && previousTouchesSupport >= 1 && (supportRejection || last.direction === 'bull');
    const doubleTop = nearResistance && previousTouchesResistance >= 1 && (resistanceRejection || last.direction === 'bear');
    const falseBreakDown = last.bottom > supportY + rangeHeight * 0.05 && last.bodyBottom < supportY && !breakoutDown;
    const falseBreakUp = last.top < resistanceY - rangeHeight * 0.05 && last.bodyTop > resistanceY && !breakoutUp;
    const lateSellRisk = nearSupport && (visualDrop > avgHeight * 0.9 || bearCount >= bullCount + 3);
    const lateBuyRisk = nearResistance && (visualRise > avgHeight * 0.9 || bullCount >= bearCount + 3);
    const axisLow = Boolean(priceAxis?.detected && priceAxis.zone === 'LOW');
    const axisHigh = Boolean(priceAxis?.detected && priceAxis.zone === 'HIGH');
    const axisMiddle = Boolean(priceAxis?.detected && priceAxis.zone === 'MID');

    let call = 0;
    let put = 0;
    const notes = [];
    const engines = [];

    let structureCall = 0;
    let structurePut = 0;
    const upTrendWeight = nearResistance ? 8 : 24;
    const downTrendWeight = nearSupport ? 8 : 24;
    if (trend === 'UP') {
        call += upTrendWeight;
        structureCall += upTrendWeight;
    }
    if (trend === 'DOWN') {
        put += downTrendWeight;
        structurePut += downTrendWeight;
    }
    if (trend === 'RANGE') {
        if (nearSupport) {
            call += 14;
            structureCall += 14;
        }
        if (nearResistance) {
            put += 14;
            structurePut += 14;
        }
    }
    if (breakoutUp) {
        call += 12;
        structureCall += 12;
    }
    if (breakoutDown) {
        put += 12;
        structurePut += 12;
    }
    engines.push({ name: 'STRUCTURE', call: structureCall, put: structurePut });

    let liquidityCall = 0;
    let liquidityPut = 0;
    if (nearSupport && last.direction === 'bull') liquidityCall += 24;
    if (nearResistance && last.direction === 'bear') liquidityPut += 24;
    if (last.bottom >= supportY - rangeHeight * 0.08) liquidityCall += last.direction === 'bull' ? 14 : 8;
    if (last.top <= resistanceY + rangeHeight * 0.08) liquidityPut += last.direction === 'bear' ? 14 : 8;
    if (lowerReject > 0.30) liquidityCall += last.direction === 'bull' ? 14 : 8;
    if (upperReject > 0.30) liquidityPut += last.direction === 'bear' ? 14 : 8;
    if (downImpulseIntoSupport) liquidityCall += 14;
    if (upImpulseIntoResistance) liquidityPut += 14;
    call += liquidityCall;
    put += liquidityPut;
    engines.push({ name: 'LIQUIDITY', call: liquidityCall, put: liquidityPut });

    let reversalCall = 0;
    let reversalPut = 0;
    if (downImpulseIntoSupport) reversalCall += 26;
    if (upImpulseIntoResistance) reversalPut += 26;
    if (supportRejection && nearSupport) reversalCall += 16;
    if (resistanceRejection && nearResistance) reversalPut += 16;
    if (nearSupport && last.direction === 'bear' && !breakoutDown) reversalCall += 10;
    if (nearResistance && last.direction === 'bull' && !breakoutUp) reversalPut += 10;
    if (doubleBottom) reversalCall += 22;
    if (doubleTop) reversalPut += 22;
    if (falseBreakDown) reversalCall += 20;
    if (falseBreakUp) reversalPut += 20;
    if (lateSellRisk && !breakoutDown) reversalCall += 14;
    if (lateBuyRisk && !breakoutUp) reversalPut += 14;
    call += reversalCall;
    put += reversalPut;
    engines.push({ name: 'REVERSAL ZONE', call: reversalCall, put: reversalPut });

    let candleCall = 0;
    let candlePut = 0;
    if (last.direction === 'bull') candleCall += 16;
    if (last.direction === 'bear') candlePut += 16;
    if (lastPower > 1.18 && last.direction === 'bull') candleCall += 10;
    if (lastPower > 1.18 && last.direction === 'bear') candlePut += 10;
    if (lastBodyPower > 1.2 && last.direction === 'bull') candleCall += 9;
    if (lastBodyPower > 1.2 && last.direction === 'bear') candlePut += 9;
    call += candleCall;
    put += candlePut;
    engines.push({ name: 'LAST CANDLE', call: candleCall, put: candlePut });

    let pressureCall = 0;
    let pressurePut = 0;
    if (bullCount > bearCount) pressureCall += 16;
    if (bearCount > bullCount) pressurePut += 16;
    if (momentum >= 3) pressureCall += 11;
    if (momentum <= -3) pressurePut += 11;
    call += pressureCall;
    put += pressurePut;
    engines.push({ name: 'PRESSURE', call: pressureCall, put: pressurePut });

    let patternCall = 0;
    let patternPut = 0;
    if (engulfBull) patternCall += 18;
    if (engulfBear) patternPut += 18;
    if (exhaustionUp) patternCall += 14;
    if (exhaustionDown) patternPut += 14;
    if (breakoutUp) patternCall += 10;
    if (breakoutDown) patternPut += 10;
    call += patternCall;
    put += patternPut;
    engines.push({ name: 'PATTERN', call: patternCall, put: patternPut });

    let qualityCall = 0;
    let qualityPut = 0;
    if (quality >= 58 && last.colorConfidence >= 0.08) {
        if (last.direction === 'bull') qualityCall += 8;
        if (last.direction === 'bear') qualityPut += 8;
    }
    call += qualityCall;
    put += qualityPut;
    engines.push({ name: 'IMAGE QUALITY', call: qualityCall, put: qualityPut });

    let decisionCall = 0;
    let decisionPut = 0;
    if (nearSupport && !breakoutDown) decisionCall += 18;
    if (nearResistance && !breakoutUp) decisionPut += 18;
    if (axisLow && !breakoutDown) decisionCall += 14;
    if (axisHigh && !breakoutUp) decisionPut += 14;
    if (lateSellRisk && !breakoutDown) decisionCall += 12;
    if (lateBuyRisk && !breakoutUp) decisionPut += 12;
    if (breakoutDown) decisionPut += 16;
    if (breakoutUp) decisionCall += 16;
    call += decisionCall;
    put += decisionPut;
    engines.push({ name: 'FINAL BIAS', call: decisionCall, put: decisionPut });

    let axisCall = 0;
    let axisPut = 0;
    if (axisLow && (nearSupport || downImpulseIntoSupport || lateSellRisk)) axisCall += 24;
    if (axisHigh && (nearResistance || upImpulseIntoResistance || lateBuyRisk)) axisPut += 24;
    if (axisLow && last.direction === 'bear' && !breakoutDown) axisCall += 10;
    if (axisHigh && last.direction === 'bull' && !breakoutUp) axisPut += 10;
    if (axisMiddle && breakoutUp) axisCall += 8;
    if (axisMiddle && breakoutDown) axisPut += 8;
    call += axisCall;
    put += axisPut;
    engines.push({ name: 'PRICE AXIS', call: axisCall, put: axisPut });

    let scenario = 'PRESSURE';
    if (falseBreakDown || falseBreakUp) {
        scenario = 'FALSE BREAK';
    } else if (axisLow && (nearSupport || downImpulseIntoSupport)) {
        scenario = 'AXIS SUPPORT';
    } else if (axisHigh && (nearResistance || upImpulseIntoResistance)) {
        scenario = 'AXIS RESISTANCE';
    } else if (doubleBottom || doubleTop) {
        scenario = 'DOUBLE ZONE';
    } else if (exhaustionUp || exhaustionDown) {
        scenario = 'REVERSAL';
    } else if (breakoutUp || breakoutDown) {
        scenario = 'BREAKOUT';
    } else if ((trend === 'UP' && momentum >= 2) || (trend === 'DOWN' && momentum <= -2)) {
        scenario = 'CONTINUATION';
    } else if (trend === 'RANGE') {
        scenario = 'RANGE EDGE';
    }

    const rawDirection = call > put ? 'CALL' : put > call ? 'PUT' : 'WAIT';
    const edge = Math.abs(call - put);
    const agreement = engines.filter(e => rawDirection === 'CALL' ? e.call > e.put : rawDirection === 'PUT' ? e.put > e.call : false).length;
    let strength = clamp(
        32 + Math.max(call, put) * 0.34 + edge * 0.48 + agreement * 4.2 + Math.min(9, lastPower * 3.5) + Math.min(8, quality * 0.08),
        0,
        97
    );
    let direction = rawDirection;

    if (rawDirection === 'CALL') notes.push('ضغط الصورة يميل للصعود مع قراءة الشمعة الأخيرة.');
    if (rawDirection === 'PUT') notes.push('ضغط الصورة يميل للهبوط مع قراءة الشمعة الأخيرة.');
    notes.push(`السيناريو: ${scenario}.`);
    if (engulfBull || engulfBear) notes.push('نمط ابتلاع بصري ظهر في آخر شمعتين.');
    if (exhaustionUp || exhaustionDown) notes.push('رفض سيولة/إرهاق قرب منطقة مهمة.');
    if (breakoutUp || breakoutDown) notes.push('اختراق بصري مع جسم شمعة قوي.');
    if (doubleBottom || doubleTop) notes.push('منطقة انعكاس متكررة ظهرت بصرياً.');
    if (falseBreakDown || falseBreakUp) notes.push('كسر كاذب محتمل قرب منطقة حساسة.');
    if (priceAxis?.detected) notes.push(`محور السعر مقروء: السعر الحالي في منطقة ${priceAxis.zone}.`);
    if (scenario === 'REVERSAL' || scenario === 'DOUBLE ZONE' || scenario === 'FALSE BREAK') {
        notes.push('العقل يعطي أولوية للمنطقة حتى لا يبيع في القاع أو يشتري في القمة.');
    }
    notes.push(`الاتجاه العام: ${trend}, اتفاق المحركات: ${agreement}/${engines.length}, جودة الصورة: ${Math.round(quality)}%.`);

    const blocks = [];
    if (quality < 30) blocks.push('جودة كشف الشموع من الصورة ضعيفة.');
    if (last.colorConfidence < 0.018) blocks.push('لون آخر شمعة غير واضح.');
    if (lastPower < 0.35) blocks.push('آخر شمعة غير مقروءة بصرياً.');
    if (scenario === 'PRESSURE') blocks.push('سيناريو غير مفهوم: لا انعكاس، لا اختراق، لا كسر كاذب، ولا منطقة واضحة.');

    if (blocks.length) {
        direction = 'WAIT';
        strength = Math.min(strength, 54);
    } else if (direction === 'WAIT') {
        direction = call >= put ? 'CALL' : 'PUT';
        strength = Math.max(strength, 55);
    }

    return {
        direction,
        rawDirection,
        strength: Math.round(strength),
        trend,
        timeframe: detectedTimeframe,
        candles: candles.length,
        entry: 'NEXT CANDLE',
        supportY,
        resistanceY,
        rangePos,
        quality: Math.round(quality),
        priceAxis,
        scenario,
        engines,
        reason: blocks.length ? `حماية SCREEN AI: ${blocks.join(' ')}` : `${notes.join(' ')} الدخول يكون مع الشمعة القادمة فقط.`,
    };
}

function drawDetectionOverlay(candles, result) {
    chartCtx.save();
    chartCtx.lineWidth = 2;
    for (const c of candles.slice(-36)) {
        chartCtx.strokeStyle = c.direction === 'bull' ? 'rgba(0,255,65,.45)' : 'rgba(255,23,77,.45)';
        chartCtx.strokeRect(Math.max(0, c.left - 1), c.top, Math.max(4, c.right - c.left + 2), c.height);
        chartCtx.beginPath();
        chartCtx.moveTo(c.x, c.top);
        chartCtx.lineTo(c.x, c.bottom);
        chartCtx.stroke();
    }
    if (result.supportY && result.resistanceY) {
        chartCtx.strokeStyle = 'rgba(0,240,255,.7)';
        chartCtx.beginPath();
        chartCtx.moveTo(0, result.supportY);
        chartCtx.lineTo(chartCanvas.width, result.supportY);
        chartCtx.stroke();
        chartCtx.strokeStyle = 'rgba(255,215,0,.7)';
        chartCtx.beginPath();
        chartCtx.moveTo(0, result.resistanceY);
        chartCtx.lineTo(chartCanvas.width, result.resistanceY);
        chartCtx.stroke();
    }
    if (result.priceAxis?.detected && result.priceAxis.y != null) {
        chartCtx.strokeStyle = result.priceAxis.zone === 'LOW' ? 'rgba(0,255,65,.88)' : result.priceAxis.zone === 'HIGH' ? 'rgba(255,23,77,.88)' : 'rgba(255,215,0,.82)';
        chartCtx.lineWidth = 2;
        chartCtx.setLineDash([8, 6]);
        chartCtx.beginPath();
        chartCtx.moveTo(0, result.priceAxis.y);
        chartCtx.lineTo(chartCanvas.width, result.priceAxis.y);
        chartCtx.stroke();
        chartCtx.setLineDash([]);
    }
    const last = candles[candles.length - 1];
    if (last) {
        chartCtx.strokeStyle = result.direction === 'CALL' ? '#00ff41' : result.direction === 'PUT' ? '#ff174d' : '#ffd700';
        chartCtx.lineWidth = 3;
        chartCtx.beginPath();
        chartCtx.arc(last.x, (last.top + last.bottom) / 2, Math.max(12, last.height * 0.42), 0, Math.PI * 2);
        chartCtx.stroke();
    }
    chartCtx.restore();
}

function updateResult(result, message = '') {
    const pair = 'SCREEN AI';
    const header = document.querySelector('.result-header');
    const directionEl = document.getElementById('result-direction');
    const pairEl = document.getElementById('result-pair');
    const strengthEl = document.getElementById('strength-value');
    const meterFill = document.getElementById('meter-fill');
    const candlesEl = document.getElementById('candles-value');
    const trendEl = document.getElementById('trend-value');
    const entryEl = document.getElementById('entry-value');
    const qualityEl = document.getElementById('quality-value');
    const scenarioEl = document.getElementById('scenario-value');
    const priceZoneEl = document.getElementById('price-zone-value');
    const reasonEl = document.getElementById('reason-text');
    const engineList = document.getElementById('engine-list');

    const dir = result.direction || 'WAIT';
    header.className = `result-header ${dir.toLowerCase()}`;
    directionEl.textContent = dir;
    pairEl.textContent = pair;
    strengthEl.textContent = `${result.strength || 0}%`;
    meterFill.style.width = `${clamp(result.strength || 0, 0, 100)}%`;
    meterFill.style.background = dir === 'CALL' ? 'var(--green)' : dir === 'PUT' ? 'var(--red)' : 'var(--gold)';
    candlesEl.textContent = result.candles || 0;
    trendEl.textContent = result.trend || '--';
    entryEl.textContent = result.entry || 'NEXT';
    qualityEl.textContent = `${result.quality || 0}%`;
    scenarioEl.textContent = result.scenario || '--';
    scenarioEl.style.color = ['REVERSAL', 'DOUBLE ZONE', 'FALSE BREAK', 'RANGE EDGE', 'AXIS SUPPORT', 'AXIS RESISTANCE'].includes(result.scenario)
        ? 'var(--gold)'
        : result.scenario === 'BREAKOUT'
            ? 'var(--cyan)'
            : 'var(--text)';
    priceZoneEl.textContent = result.priceAxis?.detected ? result.priceAxis.zone : '--';
    priceZoneEl.style.color = result.priceAxis?.zone === 'LOW'
        ? 'var(--green)'
        : result.priceAxis?.zone === 'HIGH'
            ? 'var(--red)'
            : result.priceAxis?.zone === 'MID'
                ? 'var(--gold)'
                : 'var(--text)';
    reasonEl.textContent = result.reason || message || 'Waiting for a chart screenshot.';

    engineList.innerHTML = (result.engines || []).map(engine => {
        const call = Math.round(engine.call || 0);
        const put = Math.round(engine.put || 0);
        const side = call > put ? 'CALL' : put > call ? 'PUT' : 'TIE';
        const color = side === 'CALL' ? 'var(--green)' : side === 'PUT' ? 'var(--red)' : 'var(--gold)';
        return `<div><span>${engine.name}</span><strong style="color:${color}">${side} ${Math.max(call, put)}</strong></div>`;
    }).join('');

    debugStrip.textContent = message || `Detected ${result.candles || 0} candles. Raw decision: ${result.rawDirection || dir}.`;
}

function setWaitingResult(message) {
    updateResult({ direction: 'WAIT', strength: 0, candles: 0, trend: '--', timeframe: detectedTimeframe, entry: 'NEXT', engines: [], reason: message }, message);
}

function analyzeScreen() {
    if (!loadedImage) {
        setWaitingResult('ارفع صورة الشارت أولاً.');
        return;
    }
    drawImageToCanvas(loadedImage);
    const candles = detectCandles();
    const priceAxis = detectPriceAxis();
    detectedTimeframe = inferTimeframe(candles, chartCanvas.width, loadedFileName);
    const result = analyzeCandles(candles, priceAxis);
    drawDetectionOverlay(candles, result);
    updateResult(result);
}

chartInput.addEventListener('change', event => loadImageFile(event.target.files[0]));
analyzeBtn.addEventListener('click', analyzeScreen);
['dragenter', 'dragover'].forEach(type => {
    uploadZone.addEventListener(type, event => {
        event.preventDefault();
        uploadZone.classList.add('dragover');
    });
});

['dragleave', 'drop'].forEach(type => {
    uploadZone.addEventListener(type, event => {
        event.preventDefault();
        uploadZone.classList.remove('dragover');
    });
});

uploadZone.addEventListener('drop', event => {
    const file = event.dataTransfer.files[0];
    loadImageFile(file);
});

resizeMatrix();
setInterval(drawMatrix, 40);
window.addEventListener('resize', resizeMatrix);
setWaitingResult('Waiting for a chart screenshot.');
