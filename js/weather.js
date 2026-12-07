/**
 * Open-Meteo weather fetcher (no API key required) with WMO weather code labels.
 */

const WMO_LABELS = {
  0: 'Clear',
  1: 'Mostly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Rain showers',
  81: 'Showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm',
  99: 'Thunderstorm',
};

export function describeWeatherCode(code) {
  return WMO_LABELS[Number(code)] || 'Clear';
}

export function getWeatherSvg(code) {
  const c = Number(code);
  // Clear
  if (c === 0) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  }
  // Partly cloudy
  if (c === 1 || c === 2) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v1.5M5.6 5.6l1.1 1.1M3 12h1.5M17.3 6.7l1.1-1.1"/><path d="M8.5 12a3.5 3.5 0 0 1 6.7-1.4"/><path d="M9 19h8.2a3.3 3.3 0 0 0 .3-6.6A4.5 4.5 0 0 0 8.8 11a3.8 3.8 0 0 0 .2 8z"/></svg>';
  }
  // Overcast / Fog
  if (c === 3 || c === 45 || c === 48) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 18h9.8a3.7 3.7 0 0 0 .4-7.4A5 5 0 0 0 8 9a4.3 4.3 0 0 0-.5 9z"/></svg>';
  }
  // Snow
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15h10a3.5 3.5 0 0 0 .3-7 4.7 4.7 0 0 0-9-1.2A4 4 0 0 0 7 15z"/><path d="M9 18.5h.01M12 20h.01M15 18.5h.01"/></svg>';
  }
  // Thunderstorm
  if (c >= 95) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15h10a3.5 3.5 0 0 0 .3-7 4.7 4.7 0 0 0-9-1.2A4 4 0 0 0 7 15z"/><path d="M13 15l-2 4h3l-2 3.5"/></svg>';
  }
  // Drizzle / Rain
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15h10a3.5 3.5 0 0 0 .3-7 4.7 4.7 0 0 0-9-1.2A4 4 0 0 0 7 15z"/><path d="M9.5 18l-1 2.5M13 18l-1 2.5M16.5 18l-1 2.5"/></svg>';
}

export async function fetchWeatherForCity(cityName, unit = 'c') {
  const query = String(cityName || '').trim();
  if (!query) throw new Error('Enter a city name');

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=en&format=json`;
  const geoRes = await fetch(geoUrl);
  if (!geoRes.ok) throw new Error('Geocoding failed');
  const geoData = await geoRes.json();
  const place = geoData?.results?.[0];
  if (!place) throw new Error(`City not found: ${query}`);

  return fetchWeatherByCoords(place.latitude, place.longitude, place.name, unit);
}

export async function fetchWeatherByCoords(lat, lon, displayCity, unit = 'c') {
  const tempUnit = unit === 'f' ? 'fahrenheit' : 'celsius';
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,weather_code&temperature_unit=${tempUnit}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather fetch failed');
  const data = await res.json();
  const cur = data?.current;
  if (!cur || typeof cur.temperature_2m !== 'number') {
    throw new Error('Weather payload missing current temperature');
  }
  return {
    city: displayCity || `${lat.toFixed(1)}, ${lon.toFixed(1)}`,
    lat,
    lon,
    temp: Math.round(cur.temperature_2m),
    code: cur.weather_code,
    unit,
    fetchedAt: Date.now(),
  };
}
