// POST /api/workshops/:id/attend against a real in-memory MongoDB. Run with `npm test` in backend/.
const { after, before, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

process.env.JWT_SECRET = 'test-secret';
const User = require('../models/User');
const Workshop = require('../models/Workshop');
const workshopRoutes = require('../routes/workshopRoutes');

let mongo;
let server;
let base;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  const app = express();
  app.use(express.json());
  app.use('/api/workshops', workshopRoutes);
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}/api/workshops`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongo.stop();
});

beforeEach(async () => {
  await User.deleteMany({});
  await Workshop.deleteMany({});
});

const makeUser = (name) => User.create({ name, email: `${name}@test.dev`, password: 'x' });
const attend = (workshop, user) =>
  fetch(`${base}/${workshop._id}/attend`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${jwt.sign({ id: user._id }, process.env.JWT_SECRET)}`, 'Content-Type': 'application/json' },
    body: '{}',
  });

test('two people pressing Attend on the last seat at once: exactly one gets it', async () => {
  const host = await makeUser('host');
  const workshop = await Workshop.create({ name: 'Last seat', seats: '1', hostedBy: host._id });
  const people = await Promise.all(Array.from({ length: 8 }, (_, i) => makeUser(`p${i}`)));

  const statuses = (await Promise.all(people.map((person) => attend(workshop, person)))).map((res) => res.status);

  assert.equal(statuses.filter((status) => status === 200).length, 1);
  assert.equal(statuses.filter((status) => status === 409).length, people.length - 1);
  assert.equal((await Workshop.findById(workshop._id)).attendees.length, 1);
});

test('the host cannot attend their own workshop', async () => {
  const host = await makeUser('host');
  const workshop = await Workshop.create({ name: 'Mine', seats: '10', hostedBy: host._id });
  assert.equal((await attend(workshop, host)).status, 403);
});

test('attending twice is refused and adds no second entry', async () => {
  const host = await makeUser('host');
  const guest = await makeUser('guest');
  const workshop = await Workshop.create({ name: 'Twice', seats: '10', hostedBy: host._id });
  assert.equal((await attend(workshop, guest)).status, 200);
  assert.equal((await attend(workshop, guest)).status, 400);
  assert.equal((await Workshop.findById(workshop._id)).attendees.length, 1);
});

test('a workshop with no seat count has no limit, as before', async () => {
  const host = await makeUser('host');
  const workshop = await Workshop.create({ name: 'Open', hostedBy: host._id });
  const people = await Promise.all([makeUser('a'), makeUser('b')]);
  for (const person of people) assert.equal((await attend(workshop, person)).status, 200);
});
