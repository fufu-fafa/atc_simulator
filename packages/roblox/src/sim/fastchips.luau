--!nocheck
--!optimize 2
--!native
-- A quicker version of the part of chips.luau that compares the spots for the buttons on the map. A taxiway like Dubai's K can have nineteen
-- others leading off it, and finding places for so many buttons takes some hundred thousand comparisons. The answers are the same as those of
-- the converted one, which stays the measure of what is right; but here everything is plain numbers, and nothing is made only to be thrown away.

local chips = require(script.Parent.chips)
local maths = require(script.Parent.maths)

local Scene, SPOTS, HIGH = chips.Scene, chips.SPOTS, chips.CHIP_H
local HARD, HIDES, COVERS, SOFT, APART = chips.HARD, chips.HIDES, chips.COVERS, chips.SOFT, chips.APART
local COUNT, NEAR, RAD = #SPOTS, APART * 1.5, math.pi / 180
local abs, min, max, sqrt = math.abs, math.min, math.max, math.sqrt

--- How far a place is from a line.
local function away(x: number, y: number, ax: number, ay: number, bx: number, by: number): number
	local dx, dy = bx - ax, by - ay
	local all = dx * dx + dy * dy
	local k = min(1, max(0, ((x - ax) * dx + (y - ay) * dy) / (if all ~= 0 then all else 1)))
	local ex, ey = x - ax - dx * k, y - ay - dy * k
	return sqrt(ex * ex + ey * ey)
end
--- Do these two lines cross?
local function meet(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean
	local x, y = bx - ax, by - ay
	if (x * (cy - ay) - y * (cx - ax)) * (x * (dy - ay) - y * (dx - ax)) >= 0 then
		return false
	end
	x, y = dx - cx, dy - cy
	return (x * (ay - cy) - y * (ax - cx)) * (x * (by - cy) - y * (bx - cx)) < 0
end
--- Does the line from a to b run through this box?
local function under(ax: number, ay: number, bx: number, by: number, x: number, y: number, w: number): boolean
	local x1, y1 = x + w, y + HIGH
	return ax > x and ax < x1 and ay > y and ay < y1 or bx > x and bx < x1 and by > y and by < y1 or meet(ax, ay, bx, by, x, y, x1, y1) or meet(ax, ay, bx, by, x1, y, x, y1)
end

--- Each button with its spots: x and y of the box, ex and ey of its middle, and the room it takes together with its line.
function Scene.constructor(self, list, taken, soft, width: number, height: number, pause)
	local n = #list
	local all, others, alone, known = table.create(n), table.create(n), table.create(n), table.create(n)
	for i, p in list do
		local px, py, w = p.x, p.y, p.w
		local x, y, ex, ey = table.create(COUNT), table.create(COUNT), table.create(COUNT), table.create(COUNT)
		local x0, x1, y0, y1 = table.create(COUNT), table.create(COUNT), table.create(COUNT), table.create(COUNT)
		local X0, X1, Y0, Y1 = math.huge, -math.huge, math.huge, -math.huge
		local sines, cosines = {}, {}
		for k, spot in SPOTS do
			local side = spot.side
			local s, c = sines[side], cosines[side]
			if not s then
				s, c = maths.sin((p.heading + side) * RAD), maths.cos((p.heading + side) * RAD)
				sines[side], cosines[side] = s, c
			end
			local bx = min(width - w - 4, max(4, px + s * (spot.far + w / 4 * abs(s)) - w / 2))
			local by = min(height - HIGH - 4, max(4, py - c * spot.far - HIGH / 2))
			x[k], y[k], ex[k], ey[k] = bx, by, bx + w / 2, by + HIGH / 2
			local a, b, d, e = min(bx, px), max(bx + w, px), min(by, py), max(by + HIGH, py)
			x0[k], x1[k], y0[k], y1[k] = a, b, d, e
			X0, X1, Y0, Y1 = min(X0, a), max(X1, b), min(Y0, d), max(Y1, e)
		end
		all[i] = { px = px, py = py, w = w, x = x, y = y, ex = ex, ey = ey, x0 = x0, x1 = x1, y0 = y0, y1 = y1, X0 = X0, X1 = X1, Y0 = Y0, Y1 = Y1 }
		known[i] = {}
		pause()
	end
	for i, a in all do
		local near = {}
		for j, b in all do
			if j ~= i and a.X0 < b.X1 + NEAR and b.X0 < a.X1 + NEAR and a.Y0 < b.Y1 + NEAR and b.Y0 < a.Y1 + NEAR then
				table.insert(near, j - 1)
			end
		end
		others[i] = near
	end
	-- What each spot costs a button, whatever the others do: how far away it is, and what it would cover.
	for i, a in all do
		local px, py, w = a.px, a.py, a.w
		local costs = table.create(COUNT)
		for k, spot in SPOTS do
			local cost, x, y, ex, ey = spot.far + abs(spot.side) * 0.4, a.x[k], a.y[k], a.ex[k], a.ey[k]
			for _, t in taken do
				if x < t.x + t.w + 3 and t.x < x + w + 3 and y < t.y + t.h + 3 and t.y < y + HIGH + 3 then
					cost += HIDES
				elseif not (px > t.x and px < t.x + t.w and py > t.y and py < t.y + t.h) and (ex > t.x and ex < t.x + t.w and ey > t.y and ey < t.y + t.h or meet(px, py, ex, ey, t.x, t.y, t.x + t.w, t.y + t.h) or meet(px, py, ex, ey, t.x + t.w, t.y, t.x, t.y + t.h)) then
					cost += HARD / 2
				end
			end
			for _, t in soft do
				if x < t.x + t.w and t.x < x + w and y < t.y + t.h and t.y < y + HIGH then
					cost += SOFT
				end
			end
			local x0, x1, y0, y1 = a.x0[k] - 5, a.x1[k] + 5, a.y0[k] - 5, a.y1[k] + 5
			for j, q in all do
				local qx, qy = q.px, q.py
				if qx < x0 or qx > x1 or qy < y0 or qy > y1 then
					continue
				end
				if qx > x and qx < x + w and qy > y and qy < y + HIGH then
					cost += COVERS
				elseif j ~= i and (qx - px) ^ 2 + (qy - py) ^ 2 > APART * APART and away(qx, qy, px, py, ex, ey) < 5 then
					cost += SOFT
				end
			end
			costs[k] = cost
		end
		alone[i] = costs
		pause()
	end
	self.all, self.others, self.alone, self.known = all, others, alone, known
end
function Scene.box(self, i: number, k: number)
	local a = self.all[i + 1]
	return { x = a.x[k + 1], y = a.y[k + 1], w = a.w, h = HIGH }
end

--- Which spots of button i are in the way of button j at its spot l, and how much: a spot, its cost, the next spot, its cost, and so on.
function Scene.clash(self, i: number, j: number, l: number)
	local known, key = self.known[i + 1], j * COUNT + l
	local found = known[key]
	if found then
		return found
	end
	found = {}
	known[key] = found
	local a, b = self.all[i + 1], self.all[j + 1]
	l += 1
	-- The other one: its line from c to d, its box, and the room they take.
	local X0, X1, Y0, Y1 = b.x0[l] - NEAR, b.x1[l] + NEAR, b.y0[l] - NEAR, b.y1[l] + NEAR
	if a.X0 >= X1 or a.X1 <= X0 or a.Y0 >= Y1 or a.Y1 <= Y0 then
		return found
	end
	local cx, cy, dx, dy, bx, by, bw = b.px, b.py, b.ex[l], b.ey[l], b.x[l], b.y[l], b.w
	local px, py, w = a.px, a.py, a.w
	local ax, ay, aex, aey, ax0, ax1, ay0, ay1 = a.x, a.y, a.ex, a.ey, a.x0, a.x1, a.y0, a.y1
	local together = (px - cx) ^ 2 + (py - cy) ^ 2 < NEAR * NEAR
	local ox, oy = dx - cx, dy - cy
	local long = sqrt(ox * ox + oy * oy)
	local beside = not together and away(px, py, cx, cy, dx, dy) < APART
	local starts = px > bx and px < bx + bw and py > by and py < by + HIGH
	local n = 0
	for k = 1, COUNT do
		if ax0[k] >= X1 or ax1[k] <= X0 or ay0[k] >= Y1 or ay1[k] <= Y0 then
			continue
		end
		local x, y, ex, ey, cost = ax[k], ay[k], aex[k], aey[k], 0
		if x < bx + bw + 3 and bx < x + w + 3 and y < by + HIGH + 3 and by < y + HIGH + 3 then
			cost = HARD
		end
		local tangled = beside or meet(px, py, ex, ey, cx, cy, dx, dy)
		if not tangled then
			if together then -- two lines from the same place may not go the same way
				local ux, uy = ex - px, ey - py
				local size = sqrt(ux * ux + uy * uy) * long
				tangled = (if size > 0 then (ux * ox + uy * oy) / size else 1) > 0.87
			else
				tangled = away(ex, ey, cx, cy, dx, dy) < APART or away(cx, cy, px, py, ex, ey) < APART or away(dx, dy, px, py, ex, ey) < APART
			end
		end
		if tangled then
			cost += HARD / 2
		end
		if starts or under(px, py, ex, ey, bx, by, bw) then
			cost += HARD / 2
		end
		if under(cx, cy, dx, dy, x, y, w) then
			cost += HARD / 2
		end
		if cost > 0 then
			found[n + 1], found[n + 2] = k - 1, cost
			n += 2
		end
	end
	return found
end

return chips
