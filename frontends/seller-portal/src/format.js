const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export const money = (cents) => usd.format((cents || 0) / 100);
export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString() : '');
