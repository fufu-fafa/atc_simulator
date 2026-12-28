--!nocheck
-- The ground of an airport as it is drawn on every map: aprons, taxiways, terminals and runways, in metres.

local Ui = require(script.Parent.Ui)
local MapLayer = require(script.Parent.MapLayer)
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Kit = require(ReplicatedStorage:WaitForChild("ATC").World.Kit)

local C = Ui.C
local NM_M = 1852
local AirportLayer = {}

--- A sharp corner less for every metre it is off, or the screen would have thousands of pieces.
local function outline(v, off: number)
	local p = {}
	for i = 1, #v, 2 do
		table.insert(p, Vector2.new(v[i], v[i + 1]))
	end
	table.insert(p, p[1])
	p = Kit.thin(p, off)
	table.remove(p)
	return p
end

--- under: the colour of the land it lies on. back: what the drawing is put into.
function AirportLayer.new(parent: GuiObject, place, under: Color3, z: number, options)
	options = options or {}
	local layer = MapLayer.new(parent, 14000, z)
	local g, airport = place.ground, place.airport
	local first = airport.ends[airport.data.runways[1].ends[1].id]
	local along = first.course - 90 -- the bars that fill a shape lie along the runways
	local apron, taxi = Ui.mix(C.ink, under, 0.12), Ui.mix(C.ink, under, 0.24)
	for _, v in g.aprons do
		layer:fill(outline(v, 9), apron, along, 34, 1)
	end
	local lines = {}
	for _, e in g.edges do
		if not e.runway then
			local p = { Vector2.new(g.nodes[e.a + 1][1], g.nodes[e.a + 1][2]) }
			for i = 1, #e.pts, 2 do
				table.insert(p, Vector2.new(e.pts[i], e.pts[i + 1]))
			end
			table.insert(p, Vector2.new(g.nodes[e.b + 1][1], g.nodes[e.b + 1][2]))
			table.insert(lines, { name = e.name, pts = p })
		end
	end
	for _, l in lines do
		local thin, dots = Kit.thin(l.pts, 1.5), {}
		for i, p in thin do
			dots[i] = { p.X, p.Y }
		end
		layer:path(dots, taxi, 23, { real = true, least = 1.5, z = 2 })
	end
	for _, v in g.terminals do
		layer:fill(outline(v, 5), Ui.mix(C.ink, under, 0.46), along, 24, 3)
	end
	for _, r in airport.data.runways do
		local a, b = airport.ends[r.ends[1].id].start, airport.ends[r.ends[2].id].start
		local line = { { a.x * NM_M, a.y * NM_M }, { b.x * NM_M, b.y * NM_M } }
		-- Dark with light edges, so that aircraft and their names stand out on it. From far away it is only a light line.
		layer:path(line, C.runway, r.widthM, { real = true, more = 3, least = options.least or 3, z = 4 })
		layer:path(line, C.tarmac, r.widthM, { real = true, least = 0, from = 1.5, z = 5 })
		-- A line across at each end, and one where landings may begin.
		for _, e in r.ends do
			local at = airport.ends[e.id]
			local s = math.rad(at.course)
			local dx, dy = math.cos(s) * r.widthM / 2, -math.sin(s) * r.widthM / 2
			for _, p in { at.start, e.displacedM and at.threshold or nil } do
				layer:path({ { p.x * NM_M - dx, p.y * NM_M - dy }, { p.x * NM_M + dx, p.y * NM_M + dy } }, C.runway, 9, { real = true, least = 1.5, z = 5 })
			end
		end
	end
	layer.lines = lines
	return layer
end

--- Names of the taxiways, runways and gates, each from the scale on (pixels for a metre) where there is room for it.
function AirportLayer.names(layer, place, ground: boolean)
	local rt = require(ReplicatedStorage.ATC.Sim.rt)
	local main = place.airport.data.taxi.main
	local first, apart = rt.re(main.names, ""), main.everyM or math.huge
	local put = {}
	layer.main = {} -- where the names of the large taxiways are
	local sorted = {}
	for _, l in layer.lines do
		if string.match(l.name, "^%u+%d*%u?$") then
			local long = 0
			for i = 2, #l.pts do
				long += (l.pts[i] - l.pts[i - 1]).Magnitude
			end
			table.insert(sorted, { l = l, long = long })
		end
	end
	table.sort(sorted, function(a, b)
		return a.long > b.long
	end)
	for _, v in sorted do
		local q = v.l.pts
		local i = (#q - 1) // 2 + (if #q > 2 then 0 else 1)
		i = math.clamp(i, 1, #q - 1)
		local at = (q[i] + q[i + 1]) / 2
		local mine = put[v.l.name] or {}
		put[v.l.name] = mine
		local clear = true
		for _, p in mine do
			if (p - at).Magnitude <= apart then
				clear = false
			end
		end
		if clear then
			table.insert(mine, at)
			local big = first:test(v.l.name)
			if big then
				table.insert(layer.main, { x = at.X, y = at.Y })
			end
			layer:name(v.l.name, at.X, at.Y, C.soft, 12, { from = if ground then main.from * (if big then 1 else 1.5) elseif big then 0.3 else math.huge, z = 6 })
		end
	end
	for _, s in place.ground.stands do
		layer:name(s.id, s["end"][1], s["end"][2], C.soft, 10, { from = 0.45, z = 6 })
	end
	layer.ends = {} -- where the names of the runways are: a place on the map, and so many pixels from there
	for _, r in place.airport.data.runways do
		local a, b = place.airport.ends[r.ends[1].id], place.airport.ends[r.ends[2].id]
		for _, v in { { a, b }, { b, a } } do
			local d = Vector2.new(v[1].start.x - v[2].start.x, v[1].start.y - v[2].start.y).Unit * 24
			layer:name(v[1].id, v[1].start.x * NM_M, v[1].start.y * NM_M, C.ink, 15, { bold = true, dx = d.X, dy = -d.Y, z = 7 })
			table.insert(layer.ends, { x = v[1].start.x * NM_M, y = v[1].start.y * NM_M, dx = d.X, dy = -d.Y })
		end
	end
end

--- Where an aircraft parked at a gate stands, in metres, and which way it looks.
function AirportLayer.parked(place, k)
	local net = place.net
	local s = net.stands:get(k.gate)
	local lane = net.nodes[net.ways[s.way + 1].from + 1]
	local perf = require(ReplicatedStorage.ATC.Places).fleet[k.type]
	local way = math.atan2(s["end"].x - lane.x, s["end"].y - lane.y)
	return s["end"].x - math.sin(way) * perf.lengthM / 2, s["end"].y - math.cos(way) * perf.lengthM / 2, math.deg(way), perf
end

return AirportLayer
