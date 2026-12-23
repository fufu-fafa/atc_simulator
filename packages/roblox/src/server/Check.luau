--!nocheck
-- What may come from a player's device. Nothing of it is taken on trust: a message that is not of the right kind goes no further.

local Check = {}

-- What a player may say, and of what kind each part has to be.
local SAY = { heading = "number", altitude = "number", speed = "number", approach = "string", direct = "string", tower = "boolean", control = "boolean", goAround = "boolean", land = "boolean", cross = "boolean", lineUp = "boolean", takeOff = "boolean", holdPosition = "boolean", go = "boolean", push = "table", taxi = "table" }

local function route(r): boolean
	local list = r.ways or r
	if type(list) ~= "table" or #list > 400 then
		return false
	end
	for _, v in list do
		if type(v) ~= "number" and type(v) ~= "string" or v ~= v then
			return false
		end
	end
	return true
end

--- Is this a list of messages at all, in the order of their time?
function Check.log(log): boolean
	if type(log) ~= "table" or #log > 5000 then
		return false
	end
	local last = -math.huge
	for _, e in log do
		if type(e) ~= "table" or type(e.tick) ~= "number" or e.tick < last or type(e.callsign) ~= "string" or type(e.instructions) ~= "table" or #e.instructions == 0 or #e.instructions > 12 then
			return false
		end
		last = e.tick
		for _, i in e.instructions do
			if type(i) ~= "table" then
				return false
			end
			for k, v in i do
				if k == "hold" then
					if type(v) ~= "string" and type(v) ~= "boolean" then
						return false
					end
				elseif type(v) ~= SAY[k] or v ~= v or type(v) == "table" and not route(v) then
					return false
				end
			end
		end
	end
	return true
end

-- For a crew the check is stricter, since what is wrong here would stop the shift for everyone: only what this desk can say, one thing at
-- a time, and only about runways, fixes and taxiways that exist. The message is put together afresh, so nothing else travels with it.
local TELLS = {
	radar = { heading = { 0, 360 }, altitude = { 0, 60000 }, speed = { 0, 600 }, approach = "runway", direct = "fix", hold = "circle", tower = true, control = true, goAround = true },
	tower = { land = true, cross = true, lineUp = true, takeOff = true, holdPosition = true, goAround = true },
	ground = { push = "route", taxi = "route", hold = true, go = true },
}
local function part(place, kind, v)
	if kind == true then
		return if v == true then true else nil
	elseif type(kind) == "table" then
		return if type(v) == "number" and v == v and v >= kind[1] and v <= kind[2] then v else nil
	elseif kind == "runway" then
		return if type(v) == "string" and place.airport.arrivals.approaches[v] then v else nil
	elseif kind == "fix" or kind == "circle" then
		return if type(v) == "string" and place.airport.beacons[v] or kind == "circle" and v == false then v else nil
	end
	-- A route: the taxiways by name, or every piece of them by number.
	if type(v) ~= "table" then
		return nil
	end
	local list, out = if type(v.ways) == "table" then v.ways else v, {}
	if #list > 300 then
		return nil
	end
	for i = 1, #list do
		local w = list[i]
		if list == v.ways then
			if type(w) ~= "number" or w % 1 ~= 0 or w < 0 or w >= #place.net.ways then
				return nil
			end
		elseif type(w) ~= "string" or #w > 12 then
			return nil
		end
		out[i] = w
	end
	return if list == v.ways then { ways = out } else out
end
--- The instructions of one message from this desk, or nil if they are not proper ones.
function Check.message(place, desk: string, instructions)
	local tells, out = TELLS[desk], {}
	if not tells or type(instructions) ~= "table" or #instructions == 0 or #instructions > 8 then
		return nil
	end
	for i = 1, #instructions do
		local said = instructions[i]
		if type(said) ~= "table" then
			return nil
		end
		local k, v = next(said)
		if k == nil or next(said, k) ~= nil or tells[k] == nil then
			return nil
		end
		local got = part(place, tells[k], v)
		if got == nil then
			return nil
		end
		out[i] = { [k] = got }
	end
	return out
end

return Check
