import {
  mean,
  sampleStandardDeviation,
  sampleCorrelation,
  sampleCovariance,
  sampleVariance,
  quantile
} from 'simple-statistics';
import { IndicatorsSync } from '@ixjb94/indicators';

export interface DailyQuantPoint {
  dateKey: string;
  rawDate: string;
  totalUSD: number;
  rate: number;
  prices: { [ticker: string]: number };
}

export interface TickerTechnicalSummary {
  ticker: string;
  lastPrice: number;
  rsi14: number | null;
  sma20: number | null;
  sma50: number | null;
  macdHist: number | null;
  bbLower: number | null;
  bbUpper: number | null;
  bbPositionPct: number | null;
  zScore20: number | null;
  isAnomaly: boolean;
  annualVolPct: number;
  proj30dP10: number;
  proj30dP50: number;
  proj30dP90: number;
  signal: 'קניית יתר' | 'מכירת יתר' | 'מגמה שורית' | 'מגמה דובית' | 'ניטרלי';
}

export interface QuantAnalyticsResult {
  riskMetrics: {
    sharpeRatio: number;
    sortinoRatio: number;
    annualVolatilityPct: number;
    maxDrawdownPct: number;
    currentDrawdownPct: number;
    peakValueUSD: number;
    betaVsBenchmark: number;
    var95DailyPct: number;
    var95DailyUSD: number;
    winDaysPct: number;
    tradingDaysCount: number;
  };
  fxAttribution: {
    startRate: number;
    endRate: number;
    fxChangePct: number;
    stockEffectILS: number;
    fxEffectILS: number;
    totalChangeILS: number;
  };
  correlationMatrix: {
    tickers: string[];
    matrix: { [t1: string]: { [t2: string]: number } };
  };
  technicalByTicker: TickerTechnicalSummary[];
  portfolioProjection30d: {
    p10USD: number;
    p50USD: number;
    p90USD: number;
    p10ILS: number;
    p50ILS: number;
    p90ILS: number;
  };
}

export function computeQuantAnalytics(
  tickers: string[],
  dailyHistory: DailyQuantPoint[],
  currentTotalUSD: number,
  costTotalUSD: number,
  usdToIls: number
): QuantAnalyticsResult {
  const emptyResult: QuantAnalyticsResult = {
    riskMetrics: {
      sharpeRatio: 0,
      sortinoRatio: 0,
      annualVolatilityPct: 0,
      maxDrawdownPct: 0,
      currentDrawdownPct: 0,
      peakValueUSD: currentTotalUSD,
      betaVsBenchmark: 1,
      var95DailyPct: 0,
      var95DailyUSD: 0,
      winDaysPct: 0,
      tradingDaysCount: 0
    },
    fxAttribution: {
      startRate: usdToIls,
      endRate: usdToIls,
      fxChangePct: 0,
      stockEffectILS: 0,
      fxEffectILS: 0,
      totalChangeILS: 0
    },
    correlationMatrix: {
      tickers,
      matrix: {}
    },
    technicalByTicker: [],
    portfolioProjection30d: {
      p10USD: currentTotalUSD,
      p50USD: currentTotalUSD,
      p90USD: currentTotalUSD,
      p10ILS: currentTotalUSD * usdToIls,
      p50ILS: currentTotalUSD * usdToIls,
      p90ILS: currentTotalUSD * usdToIls
    }
  };

  if (dailyHistory.length < 5 || tickers.length === 0) {
    return emptyResult;
  }

  // 1. Portfolio daily returns & drawdown series
  const portReturns: number[] = [];
  const portLogReturns: number[] = [];
  const benchmarkReturns: number[] = [];
  const tickerReturns: { [ticker: string]: number[] } = {};
  tickers.forEach(t => {
    tickerReturns[t] = [];
  });

  let peakUSD = dailyHistory[0].totalUSD;
  let maxDrawdownPct = 0;

  for (let i = 0; i < dailyHistory.length; i++) {
    const val = dailyHistory[i].totalUSD;
    if (val > peakUSD) peakUSD = val;
    if (peakUSD > 0) {
      const dd = ((val - peakUSD) / peakUSD) * 100;
      if (dd < maxDrawdownPct) maxDrawdownPct = dd;
    }

    if (i > 0) {
      const prevVal = dailyHistory[i - 1].totalUSD;
      const r = prevVal > 0 ? (val - prevVal) / prevVal : 0;
      portReturns.push(r);
      if (prevVal > 0 && val > 0) {
        portLogReturns.push(Math.log(val / prevVal));
      }

      // Benchmark: prefer SPY if present, otherwise VOO
      const prevBench = dailyHistory[i - 1].prices['SPY'] ?? dailyHistory[i - 1].prices['VOO'];
      const curBench = dailyHistory[i].prices['SPY'] ?? dailyHistory[i].prices['VOO'];
      const br = prevBench && curBench && prevBench > 0 ? (curBench - prevBench) / prevBench : 0;
      benchmarkReturns.push(br);

      tickers.forEach(t => {
        const p0 = dailyHistory[i - 1].prices[t];
        const p1 = dailyHistory[i].prices[t];
        tickerReturns[t].push(p0 && p1 && p0 > 0 ? (p1 - p0) / p0 : 0);
      });
    }
  }

  if (currentTotalUSD > peakUSD) peakUSD = currentTotalUSD;
  const currentDrawdownPct = peakUSD > 0 ? ((currentTotalUSD - peakUSD) / peakUSD) * 100 : 0;

  const tradingDays = 252;
  const riskFreeAnnual = 0.04;
  const avgDailyRet = portReturns.length > 0 ? mean(portReturns) : 0;
  const stdDailyRet = portReturns.length > 1 ? sampleStandardDeviation(portReturns) : 0;
  const annualReturn = avgDailyRet * tradingDays;
  const annualVol = stdDailyRet * Math.sqrt(tradingDays);
  const sharpeRatio = annualVol > 0 ? (annualReturn - riskFreeAnnual) / annualVol : 0;

  const downsideSquaredSum = portReturns.reduce((acc, r) => acc + (r < 0 ? r * r : 0), 0);
  const downsideDevDaily = portReturns.length > 0 ? Math.sqrt(downsideSquaredSum / portReturns.length) : 0;
  const downsideDevAnnual = downsideDevDaily * Math.sqrt(tradingDays);
  const sortinoRatio = downsideDevAnnual > 0 ? (annualReturn - riskFreeAnnual) / downsideDevAnnual : 0;

  let betaVsBenchmark = 1;
  if (benchmarkReturns.length > 2) {
    const benchVar = sampleVariance(benchmarkReturns);
    if (benchVar > 0) {
      betaVsBenchmark = sampleCovariance(portReturns, benchmarkReturns) / benchVar;
    }
  }

  const var95DailyFraction = portReturns.length >= 5 ? quantile(portReturns, 0.05) : 0;
  const var95DailyPct = var95DailyFraction * 100;
  const var95DailyUSD = Math.abs(Math.min(0, var95DailyFraction)) * currentTotalUSD;
  const positiveDays = portReturns.filter(r => r > 0).length;
  const winDaysPct = portReturns.length > 0 ? (positiveDays / portReturns.length) * 100 : 0;

  // 2. FX Attribution (Stock USD gains vs USD/ILS movement)
  const startRate = dailyHistory[0]?.rate || usdToIls;
  const endRate = usdToIls;
  const fxChangePct = startRate > 0 ? ((endRate - startRate) / startRate) * 100 : 0;
  const stockEffectILS = (currentTotalUSD - costTotalUSD) * startRate;
  const fxEffectILS = currentTotalUSD * (endRate - startRate);
  const totalChangeILS = stockEffectILS + fxEffectILS;

  // 3. Pairwise Correlation Matrix
  const matrix: { [t1: string]: { [t2: string]: number } } = {};
  tickers.forEach(t1 => {
    matrix[t1] = {};
    tickers.forEach(t2 => {
      if (t1 === t2) {
        matrix[t1][t2] = 1;
      } else if (tickerReturns[t1].length > 2 && tickerReturns[t2].length > 2) {
        const std1 = sampleStandardDeviation(tickerReturns[t1]);
        const std2 = sampleStandardDeviation(tickerReturns[t2]);
        if (std1 > 0 && std2 > 0) {
          const corr = sampleCorrelation(tickerReturns[t1], tickerReturns[t2]);
          matrix[t1][t2] = Number.isFinite(corr) ? corr : 0;
        } else {
          matrix[t1][t2] = 0;
        }
      } else {
        matrix[t1][t2] = 0;
      }
    });
  });

  // 4. Technical Indicators & 30-day Projection per Ticker
  const ta = new IndicatorsSync();
  const horizonDays = 30;
  const technicalByTicker: TickerTechnicalSummary[] = tickers.map(ticker => {
    const closes = dailyHistory
      .map(d => d.prices[ticker])
      .filter((p): p is number => typeof p === 'number' && p > 0);
    const lastPrice = closes[closes.length - 1] || 0;

    const rsiArr = closes.length >= 15 ? ta.rsi(closes, 14) : [];
    const rsi14 = rsiArr.length > 0 ? rsiArr[rsiArr.length - 1] : null;

    const sma20Arr = closes.length >= 20 ? ta.sma(closes, 20) : [];
    const sma20 = sma20Arr.length > 0 ? sma20Arr[sma20Arr.length - 1] : null;

    const sma50Arr = closes.length >= 50 ? ta.sma(closes, 50) : [];
    const sma50 = sma50Arr.length > 0 ? sma50Arr[sma50Arr.length - 1] : null;

    let macdHist: number | null = null;
    if (closes.length >= 35) {
      const macdRes = ta.macd(closes, 12, 26, 9);
      const histArr = macdRes[2] || [];
      if (histArr.length > 0) macdHist = histArr[histArr.length - 1];
    }

    let bbLower: number | null = null;
    let bbUpper: number | null = null;
    let bbPositionPct: number | null = null;
    if (closes.length >= 20) {
      const bbRes = ta.bbands(closes, 20, 2);
      const lowerArr = bbRes[0] || [];
      const upperArr = bbRes[2] || [];
      if (lowerArr.length > 0 && upperArr.length > 0) {
        bbLower = lowerArr[lowerArr.length - 1];
        bbUpper = upperArr[upperArr.length - 1];
        if (bbUpper > bbLower) {
          bbPositionPct = ((lastPrice - bbLower) / (bbUpper - bbLower)) * 100;
        }
      }
    }

    let zScore20: number | null = null;
    if (closes.length >= 20) {
      const window20 = closes.slice(-20);
      const m20 = mean(window20);
      const s20 = sampleStandardDeviation(window20);
      if (s20 > 0) {
        zScore20 = (lastPrice - m20) / s20;
      }
    }
    const isAnomaly = zScore20 !== null && Math.abs(zScore20) >= 2;

    const logRets: number[] = [];
    for (let i = 1; i < closes.length; i++) {
      if (closes[i - 1] > 0 && closes[i] > 0) {
        logRets.push(Math.log(closes[i] / closes[i - 1]));
      }
    }
    const mu = logRets.length > 0 ? mean(logRets) : 0;
    const sigma = logRets.length > 1 ? sampleStandardDeviation(logRets) : 0;
    const annualVolPct = sigma * Math.sqrt(tradingDays) * 100;

    const drift = (mu - 0.5 * sigma * sigma) * horizonDays;
    const volHorizon = sigma * Math.sqrt(horizonDays);
    const proj30dP10 = lastPrice * Math.exp(drift - 1.28155 * volHorizon);
    const proj30dP50 = lastPrice * Math.exp(drift);
    const proj30dP90 = lastPrice * Math.exp(drift + 1.28155 * volHorizon);

    let signal: TickerTechnicalSummary['signal'] = 'ניטרלי';
    if (rsi14 !== null && rsi14 >= 70) {
      signal = 'קניית יתר';
    } else if (rsi14 !== null && rsi14 <= 30) {
      signal = 'מכירת יתר';
    } else if (sma20 !== null && sma50 !== null) {
      if (lastPrice > sma20 && sma20 > sma50) signal = 'מגמה שורית';
      else if (lastPrice < sma20 && sma20 < sma50) signal = 'מגמה דובית';
    }

    return {
      ticker,
      lastPrice,
      rsi14,
      sma20,
      sma50,
      macdHist,
      bbLower,
      bbUpper,
      bbPositionPct,
      zScore20,
      isAnomaly,
      annualVolPct,
      proj30dP10,
      proj30dP50,
      proj30dP90,
      signal
    };
  });

  // 5. Portfolio 30-day Projection
  const pMu = portLogReturns.length > 0 ? mean(portLogReturns) : 0;
  const pSigma = portLogReturns.length > 1 ? sampleStandardDeviation(portLogReturns) : 0;
  const pDrift = (pMu - 0.5 * pSigma * pSigma) * horizonDays;
  const pVolHorizon = pSigma * Math.sqrt(horizonDays);
  const p10USD = currentTotalUSD * Math.exp(pDrift - 1.28155 * pVolHorizon);
  const p50USD = currentTotalUSD * Math.exp(pDrift);
  const p90USD = currentTotalUSD * Math.exp(pDrift + 1.28155 * pVolHorizon);

  return {
    riskMetrics: {
      sharpeRatio,
      sortinoRatio,
      annualVolatilityPct: annualVol * 100,
      maxDrawdownPct,
      currentDrawdownPct,
      peakValueUSD: peakUSD,
      betaVsBenchmark,
      var95DailyPct,
      var95DailyUSD,
      winDaysPct,
      tradingDaysCount: dailyHistory.length
    },
    fxAttribution: {
      startRate,
      endRate,
      fxChangePct,
      stockEffectILS,
      fxEffectILS,
      totalChangeILS
    },
    correlationMatrix: {
      tickers,
      matrix
    },
    technicalByTicker,
    portfolioProjection30d: {
      p10USD,
      p50USD,
      p90USD,
      p10ILS: p10USD * usdToIls,
      p50ILS: p50USD * usdToIls,
      p90ILS: p90USD * usdToIls
    }
  };
}
