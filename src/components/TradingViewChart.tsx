import { useEffect, useRef } from 'react';
import {
  createChart,
  ColorType,
  AreaSeries,
  LineSeries,
  UTCTimestamp
} from 'lightweight-charts';

interface SeriesPoint {
  time: number; // Unix seconds
  value: number;
}

interface TradingViewChartProps {
  data: SeriesPoint[];
  sma20Data?: SeriesPoint[];
  sma50Data?: SeriesPoint[];
  darkMode: boolean;
  currencyPrefix?: string;
  showTime?: boolean;
}

function toSortedUniqueSeries(points: SeriesPoint[]) {
  const map = new Map<number, number>();
  for (const p of points) {
    if (Number.isFinite(p.time) && Number.isFinite(p.value)) {
      map.set(Math.floor(p.time), p.value);
    }
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([t, value]) => ({ time: t as UTCTimestamp, value }));
}

export function TradingViewChart({
  data,
  sma20Data,
  sma50Data,
  darkMode,
  currencyPrefix = '$',
  showTime = false
}: TradingViewChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: darkMode ? '#111827' : '#ffffff' },
        textColor: darkMode ? '#94a3b8' : '#475569'
      },
      grid: {
        vertLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
        horzLines: { color: darkMode ? '#1e293b' : '#f1f5f9' }
      },
      width: container.clientWidth,
      height: 360,
      timeScale: {
        timeVisible: showTime,
        secondsVisible: false,
        borderColor: darkMode ? '#334155' : '#e2e8f0'
      },
      rightPriceScale: {
        borderColor: darkMode ? '#334155' : '#e2e8f0'
      },
      localization: {
        priceFormatter: (price: number) =>
          `${currencyPrefix}${price.toLocaleString(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })}`
      }
    });

    const areaSeries = chart.addSeries(AreaSeries, {
      lineColor: '#4f46e5',
      topColor: 'rgba(79, 70, 229, 0.35)',
      bottomColor: 'rgba(79, 70, 229, 0.02)',
      lineWidth: 2
    });
    areaSeries.setData(toSortedUniqueSeries(data));

    if (sma20Data && sma20Data.length > 0) {
      const sma20Series = chart.addSeries(LineSeries, {
        color: '#10b981',
        lineWidth: 2,
        title: 'SMA 20'
      });
      sma20Series.setData(toSortedUniqueSeries(sma20Data));
    }

    if (sma50Data && sma50Data.length > 0) {
      const sma50Series = chart.addSeries(LineSeries, {
        color: '#f59e0b',
        lineWidth: 2,
        title: 'SMA 50'
      });
      sma50Series.setData(toSortedUniqueSeries(sma50Data));
    }

    chart.timeScale().fitContent();

    const resizeObserver = new ResizeObserver(() => {
      if (containerRef.current) {
        chart.applyOptions({ width: containerRef.current.clientWidth });
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
    };
  }, [data, sma20Data, sma50Data, darkMode, currencyPrefix, showTime]);

  return <div ref={containerRef} className="w-full h-[360px]" dir="ltr" />;
}
