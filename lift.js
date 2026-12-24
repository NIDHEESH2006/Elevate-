// Lift simulator (runs on the server). Later, ESP32 sensor readings replace the random parts.
const store = require('./store');
const FLOORS = 20, CAPACITY = 8;
const cars = [
  { name: 'Lift A', floor: 6, riders: 3, target: null, wait: 0, trips: 0, brake: 31 },
  { name: 'Lift B', floor: 14, riders: 2, target: null, wait: 0, trips: 0, brake: 69 },
];
const requests = []; // oldest first, so array order is priority order

const reserved = car => requests.filter(r => r.car === car.name && r.status === 'coming')
  .reduce((n, r) => n + r.pax, 0);
const freeSeats = car => Math.max(0, CAPACITY - car.riders - reserved(car));
const isActive = r => r.status === 'waiting' || r.status === 'coming';

function addRequest(user, floor, dir, pax) {
  requests.push({ user, floor, dir, pax, status: 'waiting', car: null, misses: 0 });
  if (requests.length > 200) {
    const old = requests.findIndex(r => !isActive(r));
    if (old >= 0) requests.splice(old, 1);
  }
  dispatch();
}

function cancelRequest(r) {
  r.status = 'cancelled';
  r.car = null;
  store.addUse(r.user, -1);
}

function dispatch() {
  requests.filter(r => r.status === 'waiting').forEach(r => {
    const cost = c => Math.abs(c.floor - r.floor) +
      (c.target && Math.sign(c.target - c.floor) !== Math.sign(r.floor - c.floor) ? 10 : 0);
    const best = cars.filter(c => freeSeats(c) >= r.pax).sort((a, b) => cost(a) - cost(b))[0];
    if (best) { r.car = best.name; r.status = 'coming'; }
  });
}

function arrive(car) {
  car.trips++;
  car.wait = 2;
  car.target = null;
  car.riders -= Math.floor(Math.random() * (car.riders + 1));
  requests.filter(r => r.car === car.name && r.status === 'coming' && r.floor === car.floor).forEach(r => {
    if (CAPACITY - car.riders >= r.pax) { car.riders += r.pax; r.status = 'arrived'; }
    else if (++r.misses >= 2) cancelRequest(r);
    else { r.status = 'waiting'; r.car = null; }
  });
  if (Math.random() < 0.4) car.riders += Math.min(freeSeats(car), 2);
}

function tick() {
  cars.forEach(car => {
    if (car.wait > 0) { car.wait--; return; }
    const next = requests.find(r => r.car === car.name && r.status === 'coming');
    if (next) car.target = next.floor;
    else if (!car.target && Math.random() < 0.15) car.target = 1 + Math.floor(Math.random() * FLOORS);
    if (!car.target) return;
    if (car.floor !== car.target) {
      car.floor += Math.sign(car.target - car.floor);
      car.brake += 0.02;
      if (car.riders && Math.random() < 0.05) car.riders--; // someone left mid-way
    }
    if (car.floor === car.target) arrive(car);
  });
  dispatch();
}

module.exports = { FLOORS, CAPACITY, cars, requests, freeSeats, isActive, addRequest, cancelRequest, tick };
