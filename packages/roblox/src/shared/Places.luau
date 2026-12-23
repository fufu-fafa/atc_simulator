--!nocheck
-- The airports there are to work at: each with its map, its rules, its shifts, and where its tower stands.
-- The same as places.ts in the web version, plus what the third dimension asks for.

local ATC = script.Parent
local Sim, Data = ATC.Sim, ATC.Data
local rt = require(Sim.rt)
local sim = require(Sim.index)
local crew = require(Data.fleet)

local Places = { fleet = crew.fleet, airlines = crew.airlines }

local function place(info)
	local map = require(Data[`{info.id}_map`])
	local shifts = require(Data[`{info.id}_shifts`])
	info.airport = sim.loadAirport(map.airport, map.arrivals)
	info.coast, info.rules = map.coast, map.rules
	info.ground = require(Data[`{info.id}_ground`])
	info.shifts, info.towers, info.grounds, info.crew = shifts.shifts, shifts.towers, shifts.grounds, shifts.crew
	info.lessons = info.lessons or {}
	return info
end

Places.list = {
	place({
		id = "cgk",
		about = "Three runways, far enough apart to work two sides at once.",
		examples = { flight = "GIA412", heading = 230, feet = 3000, fix = "DKI", runway = "25L", cross = "X25R", route = "NC4 NP2 N1" },
		lessons = require(Sim.lessons).LESSONS,
		-- Between the two pairs of runways, in metres east and north like the rest of the map.
		tower = { x = -720, y = -240 },
		look = { land = Color3.fromRGB(104, 128, 78), far = Color3.fromRGB(110, 132, 88), patch = Color3.fromRGB(92, 118, 68), trees = 260, city = Color3.fromRGB(196, 190, 180), haze = Color3.fromRGB(199, 214, 224), sea = "north" },
		piers = { T1 = true, T2 = true },
	}),
	place({
		id = "dxb",
		about = "Two runways side by side, one stream of A380s and 777s.",
		examples = { flight = "UAE412", heading = 280, feet = 2000, fix = "GIRGO", runway = "30L", cross = "X30R", route = "Z L4 M M14A" },
		tower = { x = -330, y = -1180 },
		look = { land = Color3.fromRGB(198, 178, 142), far = Color3.fromRGB(206, 187, 152), patch = Color3.fromRGB(186, 165, 128), trees = 60, city = Color3.fromRGB(214, 204, 188), haze = Color3.fromRGB(226, 216, 198), tall = true },
		piers = {},
	}),
}

function Places.find(id: string)
	for _, p in Places.list do
		if p.id == id then
			return p
		end
	end
	return Places.list[1]
end

--- The taxiway network, put together when it is first needed. It takes a while, so let it run in a job of its own.
function Places.net(p)
	if not p.net then
		p.net = sim.GroundNet.new(p.ground, p.airport)
	end
	return p.net
end

--- Any shift of a place by its name: which position it is for, and its data.
function Places.shift(p, id: string)
	for kind, list in { radar = p.shifts, tower = p.towers, ground = p.grounds } do
		for _, s in list do
			if s.id == id then
				return kind, s
			end
		end
	end
	for _, l in p.lessons do
		if l.id == id then
			return if l.radar then "radar" elseif l.field.ground then "ground" else "tower", l.radar or l.field, l
		end
	end
	return nil
end

--- A fresh simulation of one shift. The same place, shift, seed and rules always give the same one.
function Places.start(p, id: string, seed: number, realistic: boolean)
	local kind, data, lesson = Places.shift(p, id)
	if not kind then
		return nil
	end
	local fleet, airlines, net = Places.fleet, Places.airlines, Places.net(p)
	if kind == "radar" then
		local arrivals = if lesson then data.traffic else sim.makeTraffic(data, p.airport, fleet, airlines, seed)
		local leaving = sim.makeDepartures(data, arrivals, airlines, seed)
		local shift = sim.Shift.new(p.airport, data, fleet, arrivals, seed, realistic and not lesson, leaving)
		return { kind = kind, sim = shift, taxi = sim.RadarGround.new(shift, net, p.rules, leaving), lesson = lesson }
	end
	local plans = if lesson
		then data.traffic
		else sim.makeTowerTraffic(data, p.airport, fleet, p.rules, airlines, net:gates(rt.map(data.departures, function(d)
			return d.runway
		end)), seed)
	return { kind = kind, sim = (if kind == "ground" then sim.Ground else sim.Tower).new(p.airport, net, p.rules, data, fleet, plans, seed, realistic and not lesson), lesson = lesson }
end

--- What a shift for the whole crew is about: the radar shift it is made from, with what the other two desks need. nil if there is none.
function Places.crewed(p, id: string)
	local extra = p.crew[id]
	for _, s in p.shifts do
		if extra and s.id == id then
			return sim.crewShift(s, extra), extra
		end
	end
	return nil
end
--- All of them at this airport, in their order.
function Places.crews(p)
	local list = {}
	for _, s in p.shifts do
		local data = Places.crewed(p, s.id)
		if data then
			table.insert(list, data)
		end
	end
	return list
end
--- A fresh one, at the moment it begins. The same place, shift, seed and rules give the same one on every device.
function Places.crew(p, id: string, seed: number, realistic: boolean)
	local data, extra = Places.crewed(p, id)
	local net = Places.net(p)
	local c = sim.Crew.new(p.airport, net, p.rules, data, Places.fleet, sim.makeCrewTraffic(data, extra, p.airport, Places.fleet, Places.airlines, seed), seed, realistic)
	while c:get_ticks() < 0 do
		c:step()
		rt.breathe()
	end
	return c
end

return Places
