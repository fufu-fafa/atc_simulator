--!nocheck
--!optimize 2
--!native
-- Quicker versions of the few functions that take most of the time: finding a way through the taxiways, and turning it into a path.
-- They give the same answers as the converted ones in ground.luau, which stay the measure of what is right: the sums are the same and
-- in the same order, but nothing is made only to be thrown away. A landing at Dubai looks at more than a hundred ways to its gate.

local rt = require(script.Parent.rt)
local geo = require(script.Parent.geo)
local ground = require(script.Parent.ground)
local maths = require(script.Parent.maths)

local GroundNet = ground.GroundNet
local NM_M, RAD = geo.NM_M, geo.RAD
local STEP, BRAKE, HALF_STRIP, ON_RUNWAY = 4, 0.7, 60, 100
local sqrt, atan2, fmod, abs, floor, ceil, min, max = math.sqrt, maths.atan2, math.fmod, math.abs, math.floor, math.ceil, math.min, math.max

local function norm360(d: number): number
	return fmod(fmod(d, 360) + 360, 360)
end
local function between(a: number, b: number): number
	return norm360(b - a + 180) - 180
end
local function towards(x0: number, y0: number, x1: number, y1: number): number
	return norm360(atan2(x1 - x0, y1 - y0) / RAD)
end

-- What a metre costs on each way is asked again and again: it is worked out once for each.
local function remember(cost)
	local known = {}
	return function(w)
		local id = w.id
		local c = known[id]
		if c == nil then
			c = cost(w)
			known[id] = c
		end
		return c
	end
end

local costsIn, costsOut = GroundNet.costsIn, GroundNet.costsOut
function GroundNet.costsIn(self, runway, likes, crossing, elsewhere)
	if likes ~= nil or elsewhere ~= nil then
		return remember(costsIn(self, runway, likes, crossing, elsewhere))
	end
	self.prices = self.prices or {}
	local key = `in {runway} {crossing}`
	if not self.prices[key] then
		self.prices[key] = remember(costsIn(self, runway, nil, crossing, nil))
	end
	return self.prices[key]
end
function GroundNet.costsOut(self, runway, goals, likes)
	if likes ~= nil then
		return remember(costsOut(self, runway, goals, likes))
	end
	self.prices = self.prices or {}
	local key = `out {runway} {table.concat(goals, " ")}`
	if not self.prices[key] then
		self.prices[key] = remember(costsOut(self, runway, goals, nil))
	end
	return self.prices[key]
end

--- For each way: those an aircraft can go on to, what their length costs, and what the bend adds.
local function onward(net)
	local all = table.create(#net.ways)
	for i, w in net.ways do
		local out = {}
		if not w.stand then
			for _, id in net.leaving[w.to + 1] do
				local n = net.ways[id + 1]
				local bend = abs(between(w["in"], n.out))
				if id ~= bit32.bxor(w.id, 1) and (n.stand or bend <= 50) then
					table.insert(out, { way = n, id = id, stand = n.stand, metres = n.length * (if n.runway then ON_RUNWAY else 1), bend = if bend > 25 then 60 else 0 })
				end
			end
		end
		all[i] = out
	end
	return all
end

function GroundNet.search(self, starts, goal, avoid, via, most, left)
	rt.breathe()
	via, most = via or {}, most or math.huge
	local ways, V = self.ways, #via
	local K = V + 1
	self.nexts = self.nexts or onward(self)
	local nexts = self.nexts
	local function reach(w, k)
		while k < V do
			local v = via[k + 1]
			if (if type(v) == "string" then w.name == v else bit32.rshift(w.id, 1) == v) then
				k += 1
			else
				break
			end
		end
		return k
	end
	-- What is open, as a heap: the cheapest on top, and of two that cost the same the one found first. With `left`, the least that is
	-- still to come counts as well.
	local keys, costs, turns, n, made = {}, {}, {}, 0, 0
	local function put(key, cost)
		n += 1
		made += 1
		local i = n
		while i > 1 do
			local up = i // 2
			if costs[up] <= cost then
				break
			end
			keys[i], costs[i], turns[i] = keys[up], costs[up], turns[up]
			i = up
		end
		keys[i], costs[i], turns[i] = key, cost, made
	end
	local best, from, done = {}, {}, {}
	for _, s in starts do
		local key = s.way * K + reach(ways[s.way + 1], 0)
		best[key] = s.cost
		put(key, if left then s.cost + left[s.way + 1] else s.cost)
	end
	while n > 0 do
		local key = keys[1]
		local lk, lc, lt = keys[n], costs[n], turns[n]
		n -= 1
		if n > 0 then
			local i = 1
			while true do
				local c = i * 2
				if c > n then
					break
				end
				if c < n and (costs[c + 1] < costs[c] or costs[c + 1] == costs[c] and turns[c + 1] < turns[c]) then
					c += 1
				end
				if costs[c] < lc or costs[c] == lc and turns[c] < lt then
					keys[i], costs[i], turns[i] = keys[c], costs[c], turns[c]
					i = c
				else
					break
				end
			end
			keys[i], costs[i], turns[i] = lk, lc, lt
		end
		if done[key] then
			continue
		end
		done[key] = true
		local cost = best[key]
		local k = key % K
		local w = ways[(key - k) / K + 1]
		if k == V and goal(w) then
			local out, at = {}, key
			while at do
				table.insert(out, floor(at / K))
				at = from[at]
			end
			return rt.reverse(out)
		end
		for _, e in nexts[w.id + 1] do
			local next = e.way
			if e.stand and not goal(next) then
				continue
			end
			local to = e.id * K + (if V == 0 then 0 else reach(next, k))
			if done[to] then
				continue
			end
			local rest = if left then left[e.id + 1] else 0
			if rest == math.huge then
				continue
			end
			local c = cost + e.metres * avoid(next) + e.bend
			if c <= most and c < (best[to] or math.huge) then
				best[to] = c
				from[to] = key
				put(to, c + rest)
			end
		end
	end
	return nil
end

--- The other way round: for each way, those that lead onto it, and what the bend adds.
local function leading(net)
	local all = table.create(#net.ways)
	for i, n in net.ways do
		local from = {}
		for _, out in net.leaving[n.from + 1] do
			local id = bit32.bxor(out, 1)
			local w = net.ways[id + 1]
			local bend = abs(between(w["in"], n.out))
			if id ~= bit32.bxor(n.id, 1) and not w.stand and (n.stand or bend <= 50) then
				table.insert(from, { at = id + 1, bend = if bend > 25 then 60 else 0 })
			end
		end
		all[i] = { metres = n.length * (if n.runway then ON_RUNWAY else 1), named = n.name ~= "", from = from }
	end
	return all
end
--- One search from the goals back over the whole airport. Which of two ways that cost the same comes first makes no difference here.
function GroundNet.back(self, goals, price)
	rt.breathe()
	local ways = self.ways
	self.leads = self.leads or leading(self)
	local leads, count = self.leads, #ways
	local left, next, done = table.create(count, math.huge), table.create(count, -1), table.create(count, false)
	local keys, costs, n = {}, {}, 0
	local function put(at, cost)
		n += 1
		local i = n
		while i > 1 do
			local up = i // 2
			if costs[up] <= cost then
				break
			end
			keys[i], costs[i] = keys[up], costs[up]
			i = up
		end
		keys[i], costs[i] = at, cost
	end
	for _, way in goals do
		left[way + 1] = 0
		put(way + 1, 0)
	end
	while n > 0 do
		local at, cost = keys[1], costs[1]
		local lk, lc = keys[n], costs[n]
		n -= 1
		if n > 0 then
			local i = 1
			while true do
				local c = i * 2
				if c > n then
					break
				end
				if c < n and costs[c + 1] < costs[c] then
					c += 1
				end
				if costs[c] >= lc then
					break
				end
				keys[i], costs[i] = keys[c], costs[c]
				i = c
			end
			keys[i], costs[i] = lk, lc
		end
		if done[at] then
			continue
		end
		done[at] = true
		local lead = leads[at]
		local own = lead.metres * price(ways[at])
		if own == math.huge then
			continue
		end
		for _, e in lead.from do
			local w = e.at
			if done[w] then
				continue
			end
			local c = cost + own + e.bend
			local least = left[w]
			if c < least then
				left[w], next[w] = c, at - 1
				put(w, c)
			elseif c == least and next[w] >= 0 then
				-- A piece of taxiway that is in the data twice: the one with a name, or else the first.
				local other = leads[next[w] + 1].named
				if if lead.named == other then at - 1 < next[w] else lead.named then
					next[w] = at - 1
				end
			end
		end
	end
	return { left = left, next = next }
end

--- Sharp corners become curves.
local function round(from)
	local q, m = {}, 0
	for i, p in from do
		if i == 1 or sqrt((from[i - 1].x - p.x) ^ 2 + (from[i - 1].y - p.y) ^ 2) > 0.05 then
			m += 1
			q[m] = p
		end
	end
	local way, long = table.create(m), table.create(m)
	for i = 1, m - 1 do
		local a, b = q[i], q[i + 1]
		way[i] = towards(a.x, a.y, b.x, b.y)
		long[i] = sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y))
	end
	-- at: which point of the line it was, or 0 on a curve.
	local out, at, n, i = table.create(m), table.create(m), 0, 1
	while i <= m do
		local bend = if i > 1 and i < m then abs(between(way[i - 1], way[i])) else 0
		if bend < 40 then
			n += 1
			out[n], at[n] = q[i], i
			i += 1
			continue
		end
		local a, s = i, 0
		while a > 1 and s + long[a - 1] <= 32 do
			s += long[a - 1]
			a -= 1
		end
		local b = i
		s = 0
		while b < m and s + long[b] <= 32 do
			s += long[b]
			b += 1
		end
		local p, c, r = q[a], q[i], q[b]
		while n > 0 and at[n] > a do
			out[n], at[n] = nil, nil
			n -= 1
		end
		for k = 1, 8 do
			local f = k / 9
			local near = if f < 0.5 then p else r
			n += 1
			at[n] = 0
			out[n] = {
				x = (1 - f) ^ 2 * p.x + 2 * f * (1 - f) * c.x + f * f * r.x,
				y = (1 - f) ^ 2 * p.y + 2 * f * (1 - f) * c.y + f * f * r.y,
				cell = near.cell,
				limit = min(p.limit, r.limit),
				name = "",
				way = near.way,
			}
		end
		-- The original goes on with b itself, even when that is the corner it has just dealt with.
		i = b
		if b == a then
			i += 1
		end
	end
	return out, n
end

--- The same line with a point every four metres, more or less, added to a longer one. Without `all`, only where each point is and the way it is on.
local function spread(q, m, all, x, y, on, n, first)
	local long, total = table.create(m), 0
	for i = 1, m - 1 do
		local a, b = q[i], q[i + 1]
		long[i] = sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y))
		total += long[i]
	end
	local parts = max(1, floor(total / STEP + 0.5))
	local step, k, s = total / parts, 1, 0
	for i = 0, parts do
		local want = i * step
		while k < m - 1 and s + long[k] < want do
			s += long[k]
			k += 1
		end
		if i == 0 and not first then
			continue
		end
		local d = long[k]
		local f = min(1, max(0, (want - s) / (if d and d ~= 0 then d else 1)))
		local a, b = q[k], q[k + 1] or q[k]
		local near = if f < 0.5 then a else b
		n += 1
		x[n], y[n], on[n] = a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, near.way
		if all then
			all[n] = { x = x[n], y = y[n], cell = near.cell, limit = near.limit, name = near.name, way = near.way }
		end
	end
	return n
end

--- The runways touched, each by the end that is in use when its own is, and where to stop before them.
local function touched(self, x, y, on, n, runway)
	local strips, ends = {}, self.airport.ends
	-- Which ways come near a runway at all, worked out once for each.
	local beside = self.beside
	if not beside then
		beside = {}
		self.beside = beside
	end
	for r0, r in self.airport.data.runways do
		local e, open = ends[r.ends[1].id], nil
		local far, sin, cos = e.lengthNm * NM_M + 80, maths.sin(e.course * RAD), maths.cos(e.course * RAD)
		local sx, sy, tx, ty = e.start.x, e.start.y, e.threshold.x, e.threshold.y
		local way, near = nil, true
		for i = 1, n do
			if on[i] ~= way then
				way = on[i]
				near = true
				if way >= 0 then
					local list = beside[way]
					if not list then
						list = {}
						for _, k in self:runwaysBy(way) do
							list[k + 1] = true
						end
						beside[way] = list
					end
					near = list[r0] == true
				end
			end
			if near then
				local px, py = x[i] / NM_M, y[i] / NM_M
				local side = ((px - tx) * cos - (py - ty) * sin) * NM_M
				if side < HALF_STRIP and side > -HALF_STRIP then
					local past = ((px - sx) * sin + (py - sy) * cos) * NM_M
					if past > -80 and past < far then
						if not open then
							local id = nil
							for _, o in r.ends do
								if o.id == runway or abs(between(ends[o.id].course, ends[runway].course)) < 90 then
									id = o.id
									break
								end
							end
							open = { runway = id, s0 = (i - 1) * STEP, s1 = 0, hold = 0 }
							table.insert(strips, open)
						end
						open.s1 = (i - 1) * STEP
						continue
					end
				end
			end
			open = nil
		end
	end
	rt.sort(strips, function(a, b)
		return a.s0 - b.s0
	end)
	for k, r in strips do
		local low = max(if k > 1 then strips[k - 1].s1 else 0, r.s0 - 200)
		local i0, best = ceil(low / STEP), -1
		local i1 = i0
		local x0, x1, y0, y1 = math.huge, -math.huge, math.huge, -math.huge
		while i1 * STEP < r.s0 do
			local px, py = x[i1 + 1], y[i1 + 1]
			x0, x1, y0, y1 = min(x0, px), max(x1, px), min(y0, py), max(y1, py)
			i1 += 1
		end
		for _, h in self.holds do
			if h.x > x0 - 9 and h.x < x1 + 9 and h.y > y0 - 9 and h.y < y1 + 9 then
				for i = i0, i1 - 1 do
					local dx, dy = x[i + 1] - h.x, y[i + 1] - h.y
					if sqrt(dx * dx + dy * dy) < 9 then
						best = max(best, i * STEP)
					end
				end
			end
		end
		r.hold = if best >= 0 then best else max(low, r.s0 - 40)
	end
	return strips
end

function GroundNet.build(self, raw, cuspAt, runway, brake, half, arriving, ways, sketch)
	rt.breathe()
	local all, x, y, on, n, cusp = if sketch then nil else {}, {}, {}, {}, 0, nil
	if cuspAt == nil then
		local q, m = round(raw)
		n = spread(q, m, all, x, y, on, 0, true)
	else
		local q, m = round(rt.slice(raw, 0, cuspAt + 1))
		n = spread(q, m, all, x, y, on, 0, true)
		cusp = (n - 1) * STEP
		q, m = round(rt.slice(raw, cuspAt))
		n = spread(q, m, all, x, y, on, n, false)
	end
	if sketch then
		return { x = {}, y = {}, v = {}, t = {}, length = (n - 1) * STEP, cells = {}, strips = touched(self, x, y, on, n, runway), cusp = cusp, names = {}, pts = {}, ways = ways, arriving = arriving, runway = runway, brake = brake }
	end
	local v, t = table.create(n, 0), table.create(n, 0)
	-- Speed: slower in bends, seen over three points to each side, and braking in time for what comes next.
	local ahead = table.create(n)
	for i = 1, n - 3 do
		ahead[i] = towards(x[i], y[i], x[i + 3], y[i + 3])
	end
	for i = 1, n do
		local limit = all[i].limit
		if i > 1 and i < n and not (cusp and abs((i - 1) * STEP - cusp) <= 12) then
			local before = if i > 3 then ahead[i - 3] else towards(x[1], y[1], x[i], y[i])
			local after = if i + 3 <= n then ahead[i] else towards(x[i], y[i], x[n], y[n])
			local bend = abs(between(before, after)) * RAD
			if bend >= 0.005 then
				limit = min(limit, max(3, sqrt(1.4 * 3 * STEP / bend)))
			end
		end
		v[i] = limit
	end
	if cusp then
		v[cusp / STEP + 1] = 0
	end
	v[n] = 0
	for i = n - 1, 1, -1 do
		v[i] = min(v[i], sqrt(v[i + 1] ^ 2 + 2 * (if all[i].cell < 0 and brake ~= 0 then brake else BRAKE) * STEP))
	end
	for i = 2, n do
		t[i] = t[i - 1] + STEP / max(0.8, (v[i] + v[i - 1]) / 2)
	end
	-- The pieces of taxiway used, and the names of the taxiways.
	local cells, last, names, seen = {}, nil, {}, {}
	for i, p in all do
		local s = (i - 1) * STEP
		if p.cell >= 0 then
			if last and last.id == p.cell and s - last.s1 <= STEP * 1.5 then
				last.s1 = s
			else
				last = { id = p.cell, s0 = s, s1 = s }
				table.insert(cells, last)
			end
		end
		if p.name ~= "" and not seen[p.name] then
			seen[p.name] = true
			table.insert(names, p.name)
		end
	end
	local strips = touched(self, x, y, on, n, runway)
	return { x = x, y = y, v = v, t = t, length = (n - 1) * STEP, cells = cells, strips = strips, cusp = cusp, names = names, pts = all, ways = ways, arriving = arriving, runway = runway, brake = brake }
end

return { costsIn = costsIn, costsOut = costsOut }
