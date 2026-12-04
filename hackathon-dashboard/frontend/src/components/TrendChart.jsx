import React, { useEffect, useRef } from 'react';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

export default function TrendChart({ config }) {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const lastTypeRef = useRef(null);
  const lastDataSigRef = useRef('');

  useEffect(() => {
    if (!canvasRef.current || !config) return;

    const nextSig = JSON.stringify(config.data || null);

    if (chartRef.current && lastTypeRef.current === config.type) {
      if (lastDataSigRef.current === nextSig) {
        return;
      }
      chartRef.current.data = config.data;
      chartRef.current.options = config.options || chartRef.current.options;
      chartRef.current.update('none');
      lastDataSigRef.current = nextSig;
      return;
    }

    if (chartRef.current) {
      chartRef.current.destroy();
    }

    chartRef.current = new Chart(canvasRef.current.getContext('2d'), config);
    lastTypeRef.current = config.type;
    lastDataSigRef.current = nextSig;
  }, [config]);

  useEffect(() => {
    return () => {
      if (chartRef.current) {
        chartRef.current.destroy();
        chartRef.current = null;
        lastTypeRef.current = null;
        lastDataSigRef.current = '';
      }
    };
  }, []);

  return (
    <div className="chart-container">
      <canvas ref={canvasRef} />
    </div>
  );
}
