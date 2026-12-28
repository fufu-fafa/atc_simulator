--!nocheck
-- The airports there are to work at: each with its map, its rules, its shifts, and where its tower stands.
-- The same as places.ts in the web version, plus what the third dimension asks for.

local ATC = script.Parent
local Sim, Data = ATC.Sim, ATC.Data
local rt = require(Sim.rt)
local sim = require(Sim.index)
local crew = require(Data.fleet)

local Places = { fleet = crew.fleet, airlines = crew.airlines }
local rgb = Color3.fromRGB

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
		-- Where the control tower really stands, in metres east and north like the rest of the map: in the middle of the three terminals.
		tower = { x = -228, y = -204 },
		-- What it looks like (see World). own: what is only there. lights: on the taxiways at night, along pieces longer than `from`, so many studs apart
		-- and so far from the middle. leaves, houses and the like: one of these colours, or something between the two.
		look = {
			own = "Jakarta",
			haze = rgb(206, 216, 220),
			land = rgb(142, 162, 104),
			soil = Enum.Material.Grass,
			airfield = rgb(154, 172, 106),
			islands = { rgb(168, 178, 114), rgb(160, 174, 108) },
			corners = 11, -- of the largest apron that is drawn as it is on the map
			mountains = { { 173, 236, 1500 }, { 169, 190, 900 }, { 156, 262, 1500 }, { 150, 240, 1300 }, { 145, 170, 900 } }, -- Salak, Pangrango and Gede
			fields = { rgb(168, 190, 104), rgb(190, 196, 116), rgb(146, 176, 104), rgb(186, 182, 130), rgb(150, 172, 144) },
			green = rgb(108, 142, 80),
			lawn = rgb(132, 170, 92),
			fairway = rgb(142, 176, 98),
			parking = rgb(124, 124, 122),
			water = rgb(84, 116, 112),
			road = rgb(98, 96, 92),
			fence = rgb(184, 180, 166),
			apron = rgb(192, 180, 156),
			taxi = rgb(168, 158, 138),
			shoulder = rgb(106, 102, 94),
			lights = { from = 55, off = 6.6, each = 15, color = "blue" },
			-- Aircraft that never move, by the hangars and the cargo halls: type, airline, where, and heading.
			parked = {
				{ "A333", "GIA", -2236, -1770, 338 }, { "B738", "GIA", -2166, -1756, 338 }, { "A333", "LNI", -2096, -1714, 338 }, { "B738", "SJY", -2026, -1700, 338 },
				{ "A320", "CTV", -2114, -1264, 158 }, { "B738", "GIA", -2002, -1222, 158 }, { "A320", "AWQ", 122, -628, 68 }, { "A333", "GIA", 94, -544, 68 },
			},
			steps = {},
			houses = { rgb(204, 118, 78), rgb(188, 102, 70), rgb(208, 184, 148), rgb(214, 202, 180), rgb(192, 134, 96) },
			blocks = { rgb(232, 224, 204), rgb(216, 206, 186), rgb(206, 206, 200) },
			walls = { rgb(220, 216, 202), rgb(206, 204, 196), rgb(214, 200, 174) },
			halls = { rgb(230, 226, 212), rgb(200, 202, 200), rgb(204, 146, 112), rgb(136, 160, 178), rgb(214, 208, 192) },
			towers = { rgb(168, 174, 178), rgb(188, 188, 184), rgb(200, 190, 170) },
			plaster = rgb(236, 226, 202),
			tiles = rgb(234, 128, 84),
			hangar = rgb(230, 226, 214),
			hangarRoof = rgb(238, 234, 222),
			doors = rgb(178, 182, 182),
			canopy = rgb(186, 88, 66),
			leaves = { rgb(54, 88, 46), rgb(92, 122, 60) },
			beyond = { "north" },
		},
	}),
	place({
		id = "dxb",
		about = "Two runways side by side, one stream of A380s and 777s.",
		examples = { flight = "UAE412", heading = 280, feet = 2000, fix = "GIRGO", runway = "30L", cross = "X30R", route = "Z L4 M M14A" },
		-- On the building between Concourses B and C.
		tower = { x = -686, y = -231 },
		look = {
			own = "Dubai",
			haze = rgb(226, 216, 198),
			land = rgb(214, 188, 142),
			soil = Enum.Material.Sand,
			ground = Enum.Material.Asphalt, -- between the taxiways
			corners = 99,
			airfield = rgb(156, 146, 124),
			islands = { rgb(206, 178, 134), rgb(196, 168, 126), rgb(176, 156, 122) },
			green = rgb(130, 154, 84),
			fairway = rgb(148, 178, 96),
			parking = rgb(140, 134, 126),
			water = rgb(78, 124, 132),
			road = rgb(98, 95, 91),
			fence = rgb(212, 196, 168),
			apron = rgb(198, 188, 166),
			taxi = rgb(166, 157, 138),
			lights = { from = 45, off = 0, each = 15, color = "green" },
			parked = {
				{ "A388", "UAE", 1412, 42, 30 }, { "A388", "UAE", 1510, 14, 30 }, { "B77W", "UAE", 1566, -56, 30 }, { "A388", "UAE", 1650, -84, 30 },
				{ "B77W", "UAE", -2436, 1382, 30 }, { "B77W", "QTR", -2366, 1340, 30 }, { "A333", "ETD", -2254, 1340, 30 },
			},
			steps = { T2 = true, Remote = true }, -- where buses take people to their aircraft
			gatehouses = true,
			gate = rgb(56, 100, 98),
			houses = { rgb(228, 208, 174), rgb(214, 190, 152), rgb(236, 222, 196), rgb(204, 178, 142), rgb(222, 200, 168), rgb(192, 168, 136) },
			blocks = { rgb(230, 214, 186), rgb(214, 196, 164), rgb(238, 230, 212), rgb(200, 196, 188) },
			walls = { rgb(226, 212, 186), rgb(212, 200, 176), rgb(232, 224, 208) },
			halls = { rgb(236, 228, 210), rgb(218, 204, 178), rgb(208, 206, 198) },
			towers = { rgb(150, 160, 164), rgb(132, 146, 154), rgb(176, 178, 176), rgb(202, 186, 158) },
			plaster = rgb(232, 216, 188),
			hangar = rgb(218, 202, 172),
			hangarRoof = rgb(224, 204, 166),
			doors = rgb(184, 180, 170),
			folded = true, -- the roofs of the hangars
			canopy = rgb(236, 226, 204),
			leaves = { rgb(78, 100, 50), rgb(112, 126, 64) },
			beyond = { "west" },
		},
	}),
	place({
		id = "lax",
		about = "Four runways in two pairs, one lands and one takes off on each side.",
		examples = { flight = "AAL412", heading = 250, feet = 3000, fix = "BASET", runway = "25L", cross = "X24L", route = "D9 E E7" },
		-- In the middle of the terminals, beside the Theme Building.
		tower = { x = 399, y = 170 },
		look = {
			own = "LosAngeles",
			haze = rgb(214, 214, 208),
			land = rgb(166, 158, 136),
			soil = Enum.Material.Sand,
			airfield = rgb(172, 158, 118),
			islands = { rgb(182, 168, 126), rgb(170, 158, 120) },
			corners = 999,
			mountains = {
				-- The San Gabriel Mountains behind the city, Mount Wilson and Mount Baldy among them; in front of them the Santa Monica Mountains and the
				-- hills of Hollywood; and in the south Palos Verdes and the Santa Ana Mountains.
				{ 18, 200, 1500, 60 }, { 27, 236, 1500, 60 }, { 36, 214, 1500, 60 }, { 44, 232, 1600, 60 }, { 53, 206, 1500, 60 }, { 61, 252, 1500, 60 }, { 70, 200, 1500, 60 }, { 78, 160, 1400, 60 },
				{ 296, 132, 1500 }, { 306, 158, 1500 }, { 316, 140, 1300 }, { 325, 164, 1500 }, { 335, 150, 1300 }, { 344, 160, 1300 }, { 353, 138, 1300 }, { 2, 142, 1200 }, { 10, 126, 1000 },
				{ 166, 104, 1100 }, { 175, 136, 1500 }, { 185, 118, 1100 }, { 107, 124, 1300 }, { 116, 104, 1300 },
			},
			green = rgb(122, 146, 88),
			lawn = rgb(116, 150, 82),
			fairway = rgb(142, 170, 98),
			beach = rgb(228, 210, 170),
			dunes = rgb(152, 146, 108),
			parking = rgb(116, 116, 114),
			water = rgb(62, 100, 122),
			road = rgb(88, 88, 88),
			fence = rgb(182, 184, 180),
			apron = rgb(204, 201, 192),
			taxi = rgb(174, 171, 161),
			shoulder = rgb(116, 112, 104),
			joined = true, -- the taxiways, which junctions cut into hundreds of pieces
			lights = { from = 55, off = 6.6, each = 15, color = "blue" },
			parked = {
				{ "A388", "QFA", -2170, -440, 353 }, { "A359", "DAL", -1870, -430, 353 }, { "B738", "AAL", -1096, -390, 353 }, { "B77W", "AAL", -690, -370, 353 }, { "B77W", "UAL", 1736, -122, 353 },
				{ "B738", "UAL", 1870, -98, 353 }, { "B748", "KAL", 1430, -960, 173 }, { "B748", "CAL", 1590, -935, 173 }, { "B77W", "CPA", 2480, -890, 83 }, { "B748", "DLH", 2480, -1010, 83 },
			},
			steps = {},
			houses = { rgb(178, 160, 138), rgb(158, 146, 132), rgb(196, 182, 158), rgb(170, 128, 104), rgb(206, 198, 184), rgb(146, 146, 144), rgb(188, 168, 144) },
			blocks = { rgb(214, 206, 192), rgb(194, 186, 172), rgb(180, 168, 150), rgb(198, 200, 198) },
			walls = { rgb(212, 208, 196), rgb(194, 190, 180), rgb(202, 190, 166) },
			halls = { rgb(226, 226, 220), rgb(192, 196, 196), rgb(172, 178, 180), rgb(206, 196, 178) },
			towers = { rgb(142, 158, 170), rgb(168, 174, 178), rgb(196, 192, 182), rgb(118, 134, 146), rgb(206, 204, 198) },
			plaster = rgb(228, 220, 204),
			tiles = rgb(166, 130, 106),
			hangar = rgb(228, 228, 222),
			hangarRoof = rgb(214, 216, 214),
			doors = rgb(176, 182, 186),
			canopy = rgb(214, 214, 208),
			leaves = { rgb(70, 94, 52), rgb(104, 120, 66) },
			beyond = { "west" },
		},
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
