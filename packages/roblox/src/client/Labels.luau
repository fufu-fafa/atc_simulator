--!nocheck
-- Gives each label a spot that does not cover another aircraft or label, and keeps it there while it stays clear. From shapes.ts.

local Labels = {}
Labels.__index = Labels

--- spots: where a label may go, from its aircraft to its corner. w, h: its size. stay: how strongly it stays where it is.
function Labels.new(spots, w: number, h: number, stay: number?)
	return setmetatable({ spots = spots, w = w, h = h, stay = stay or 1, at = {} }, Labels)
end

function Labels:clear()
	self.at = {}
end

--- planes: { { id, x, y, reach } }. taken: places to leave free if there is another ({ { x, y, w, h } }). Fills `at` with the place of each label.
function Labels:place(planes, width: number, height: number, taken)
	local w, h, spots = self.w, self.h, self.spots
	local done, at = {}, {}
	taken = taken or {}
	for _, p in planes do
		local old = self.at[p.id] and self.at[p.id].spot or 1
		local out = math.max(0, (p.reach or 0) - 15)
		local best, low = nil, math.huge
		for k = 0, #spots do
			local n = if k == 0 then old else k
			local s = spots[n]
			local cx, cy = s[1] + w / 2, s[2] + h / 2
			local far = out / math.sqrt(cx * cx + cy * cy)
			local x, y = p.x + s[1] + cx * far, p.y + s[2] + cy * far
			local cost = (n - 1) * 0.05 - (if n == old then self.stay else 0)
			if x < 4 or x + w > width or y < 4 or y + h > height - 4 then
				cost += 20
			end
			for _, o in done do
				if x < o.x + w and o.x < x + w and y < o.y + h and o.y < y + h then
					cost += 10
				end
			end
			for _, o in taken do
				if x < o.x + o.w and o.x < x + w and y < o.y + o.h and o.y < y + h then
					cost += 4
				end
			end
			if cost < low then
				for _, q in planes do
					if q ~= p and q.x > x - 10 and q.x < x + w + 4 and q.y > y - 10 and q.y < y + h + 10 then
						cost += 6
					end
				end
			end
			if cost < low then
				low = cost
				best = { x = x, y = y, w = w, h = h, spot = n, id = p.id }
			end
		end
		table.insert(done, best)
		at[p.id] = best
	end
	self.at = at
end

--- The label at this place on the screen.
function Labels:hit(x: number, y: number): string?
	for id, l in self.at do
		if x > l.x - 4 and x < l.x + l.w and y > l.y - 4 and y < l.y + l.h + 4 then
			return id
		end
	end
	return nil
end

return Labels
