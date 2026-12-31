// Weather from open-meteo.com (free, no account). Only used after the user enters a city.
const { net } = require('electron');

const TEXT = [[0, 'Clear'], [2, 'Partly cloudy'], [3, 'Cloudy'], [48, 'Fog'], [57, 'Drizzle'], [67, 'Rain'], [77, 'Snow'], [82, 'Showers'], [86, 'Snow showers'], [99, 'Thunderstorm']];
let place = null; // the last city that was looked up

async function get(url) {
  const answer = await net.fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!answer.ok) throw new Error('weather server answered ' + answer.status);
  return answer.json();
}

async function weather(city, unit) {
  if (!place || place.asked !== city) {
    const found = (await get('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(city))).results;
    if (!found || !found.length) return { error: `"${city}" was not found` };
    place = { asked: city, name: found[0].name, country: found[0].country || '', lat: found[0].latitude, lon: found[0].longitude };
  }
  const now = await get(`https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}`
    + `&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto&temperature_unit=${unit === 'F' ? 'fahrenheit' : 'celsius'}`);
  const code = now.current.weather_code;
  return {
    place: place.country ? `${place.name}, ${place.country}` : place.name,
    temp: Math.round(now.current.temperature_2m), text: (TEXT.find(([max]) => code <= max) || [0, ''])[1],
    high: Math.round(now.daily.temperature_2m_max[0]), low: Math.round(now.daily.temperature_2m_min[0]),
  };
}

module.exports = { weather };
