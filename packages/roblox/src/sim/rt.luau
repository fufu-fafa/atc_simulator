--!nocheck
--!optimize 2
-- What the converted simulation needs from JavaScript: arrays that count from 0 in callbacks, maps that keep their order,
-- text helpers, regular expressions and the random numbers. Arrays start at 1, as everywhere in Luau, and hold false where
-- the original has null, so that they never have a gap.

local rt = {}

-- Truth and numbers.
function rt.truthy(v: any): boolean
	return v ~= nil and v ~= false and v ~= 0 and v ~= "" and v == v
end
local truthy = rt.truthy

function rt.either(a: any, b: any): any
	return if truthy(a) then a else b
end

function rt.opt(v: any, get: (any) -> any): any
	if v == nil or v == false then
		return nil
	end
	return get(v)
end

function rt.below(a: number?, b: number?): boolean
	return a ~= nil and b ~= nil and a < b
end

function rt.atMost(a: number?, b: number?): boolean
	return a ~= nil and b ~= nil and a <= b
end

function rt.num(v: any): number
	if v == true then
		return 1
	elseif v == false or v == "" then
		return 0
	end
	return tonumber(v) or 0 / 0
end

function rt.isFinite(v: any): boolean
	return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge
end

function rt.hypot(x: number, y: number): number
	return math.sqrt(x * x + y * y)
end

--- Digits after the point. A number exactly half way goes up, as in JavaScript.
function rt.toFixed(v: number, digits: number): string
	local m = 10 ^ digits
	if (v * m * 2) % 2 == 1 then
		return string.format(`%.{digits}f`, (math.floor(v * m) + 1) / m)
	end
	return string.format(`%.{digits}f`, v)
end

function rt.toLocaleString(v: number): string
	local whole, rest = math.modf(math.abs(v))
	local s = string.format("%d", whole)
	while true do
		local n
		s, n = string.gsub(s, "^(%d+)(%d%d%d)", "%1,%2")
		if n == 0 then
			break
		end
	end
	if rest > 0.0005 then
		s ..= string.gsub(string.sub(string.format("%.3f", rest), 2), "0+$", "")
	end
	return if v < 0 then "-" .. s else s
end

-- Random numbers: the same series as the original for the same seed.
local function imul(a: number, b: number): number
	local ah, al = bit32.rshift(a, 16), bit32.band(a, 0xFFFF)
	local bh, bl = bit32.rshift(b, 16), bit32.band(b, 0xFFFF)
	return bit32.band(bit32.lshift(bit32.band(ah * bl + al * bh, 0xFFFF), 16) + al * bl, 0xFFFFFFFF)
end
rt.imul = imul

function rt.random(seed: number): () -> number
	local a = seed % 4294967296
	return function()
		a = (a + 0x6D2B79F5) % 4294967296
		local t = imul(bit32.bxor(a, bit32.rshift(a, 15)), bit32.bor(1, a))
		t = bit32.bxor((t + imul(bit32.bxor(t, bit32.rshift(t, 7)), bit32.bor(61, t))) % 4294967296, t)
		return bit32.bxor(t, bit32.rshift(t, 14)) / 4294967296
	end
end

-- Long work can be spread over several frames: it runs as a coroutine, and stops for a breath once its time in this frame is up.
local deadline = math.huge
function rt.breathe()
	if deadline < math.huge and os.clock() > deadline then
		coroutine.yield()
	end
end

--- Goes on with it for so many seconds. Returns whether it is finished.
function rt.work(job: thread, seconds: number): boolean
	local was = deadline
	deadline = os.clock() + seconds
	local ok, err = coroutine.resume(job)
	deadline = was
	if not ok then
		error(`{err}\n{debug.traceback(job)}`, 0)
	end
	return coroutine.status(job) == "dead"
end

-- Arrays.
function rt.isArray(t: any): boolean
	return type(t) == "table" and getmetatable(t) == nil and (t[1] ~= nil or next(t) == nil)
end
local isArray = rt.isArray

function rt.push(t, ...)
	local n = #t
	for i = 1, select("#", ...) do
		t[n + i] = (select(i, ...))
	end
	return #t
end

function rt.pushAll(t, from)
	local n = #t
	for i, v in ipairs(from) do
		t[n + i] = v
	end
	return #t
end

function rt.copy(t)
	return table.clone(t)
end

function rt.concat(...)
	local out, n = {}, 0
	for i = 1, select("#", ...) do
		for _, v in ipairs((select(i, ...))) do
			n += 1
			out[n] = v
		end
	end
	return out
end

function rt.shift(t)
	return table.remove(t, 1)
end

function rt.unshift(t, v)
	table.insert(t, 1, v)
	return #t
end

function rt.slice(t, from: number?, to: number?)
	local n = #t
	local a, b = from or 0, to or n
	if a < 0 then
		a = math.max(0, n + a)
	end
	if b < 0 then
		b = n + b
	end
	return table.move(t, a + 1, math.min(b, n), 1, {})
end

function rt.splice(t, from: number, count: number?)
	local n = #t
	local a = if from < 0 then math.max(0, n + from) else math.min(from, n)
	local k = math.min(count or n, n - a)
	local out = table.move(t, a + 1, a + k, 1, {})
	table.move(t, a + k + 1, n, a + 1)
	for i = n, n - k + 1, -1 do
		t[i] = nil
	end
	return out
end

function rt.indexOf(t, v): number
	return (table.find(t, v) or 0) - 1
end

function rt.includes(t, v): boolean
	return table.find(t, v) ~= nil
end

function rt.find(t, test)
	for i, v in ipairs(t) do
		if truthy(test(v, i - 1)) then
			return v
		end
	end
	return nil
end

function rt.findIndex(t, test): number
	for i, v in ipairs(t) do
		if truthy(test(v, i - 1)) then
			return i - 1
		end
	end
	return -1
end

function rt.filter(t, test)
	local out, n = {}, 0
	for i, v in ipairs(t) do
		if truthy(test(v, i - 1, t)) then
			n += 1
			out[n] = v
		end
	end
	return out
end

function rt.map(t, make)
	local out = table.create(#t)
	for i, v in ipairs(t) do
		out[i] = make(v, i - 1, t)
	end
	return out
end

--- The same for results that may be null.
function rt.mapNull(t, make)
	local out = table.create(#t)
	for i, v in ipairs(t) do
		out[i] = make(v, i - 1, t) or false
	end
	return out
end

function rt.some(t, test): boolean
	for i, v in ipairs(t) do
		if truthy(test(v, i - 1)) then
			return true
		end
	end
	return false
end

function rt.every(t, test): boolean
	for i, v in ipairs(t) do
		if not truthy(test(v, i - 1)) then
			return false
		end
	end
	return true
end

function rt.reduce(t, join, first)
	local got, from = first, 1
	if got == nil then
		got, from = t[1], 2
	end
	for i = from, #t do
		got = join(got, t[i], i - 1)
	end
	return got
end

function rt.forEach(t, run)
	for i, v in ipairs(t) do
		run(v, i - 1)
		if i % 32 == 0 then
			rt.breathe()
		end
	end
end

function rt.flatMap(t, make)
	local out, n = {}, 0
	for i, v in ipairs(t) do
		local got = make(v, i - 1)
		if isArray(got) then
			for _, w in ipairs(got) do
				n += 1
				out[n] = w
			end
		elseif got ~= nil then
			n += 1
			out[n] = got
		end
	end
	return out
end
rt.flatMapNull = rt.flatMap

function rt.flat(t)
	return rt.flatMap(t, function(v)
		return v
	end)
end

function rt.join(t, between: string?): string
	local out = table.create(#t)
	for i, v in ipairs(t) do
		out[i] = if v == false then "" else tostring(v)
	end
	return table.concat(out, between or ",")
end

function rt.reverse(t)
	local n = #t
	for i = 1, n // 2 do
		t[i], t[n - i + 1] = t[n - i + 1], t[i]
	end
	return t
end

--- Sorts in place and keeps equal ones in their order, which table.sort does not.
function rt.sort(t, compare)
	local n = #t
	compare = compare or function(a, b)
		local p, q = tostring(a), tostring(b)
		return if p < q then -1 elseif p > q then 1 else 0
	end
	if n <= 12 then
		for i = 2, n do
			local v, j = t[i], i - 1
			while j >= 1 and compare(t[j], v) > 0 do
				t[j + 1] = t[j]
				j -= 1
			end
			t[j + 1] = v
		end
		return t
	end
	local from, to, width = t, table.create(n), 1
	while width < n do
		for low = 1, n, width * 2 do
			local mid, high = math.min(low + width, n + 1), math.min(low + width * 2, n + 1)
			local a, b = low, mid
			for k = low, high - 1 do
				if a < mid and (b >= high or compare(from[a], from[b]) <= 0) then
					to[k] = from[a]
					a += 1
				else
					to[k] = from[b]
					b += 1
				end
			end
		end
		from, to = to, from
		width *= 2
	end
	if from ~= t then
		table.move(from, 1, n, 1, t)
	end
	return t
end

function rt.at(t, i: number)
	return if i < 0 then t[#t + 1 + i] else t[i + 1]
end

function rt.fill(t, v)
	for i = 1, #t do
		t[i] = v
	end
	return t
end

function rt.max(t): number
	local got = -math.huge
	for _, v in ipairs(t) do
		if v > got then
			got = v
		end
	end
	return got
end

function rt.min(t): number
	local got = math.huge
	for _, v in ipairs(t) do
		if v < got then
			got = v
		end
	end
	return got
end

--- Array.from: of a length, a list, a set or a map.
function rt.from(source, make)
	local list = source
	if getmetatable(source) then
		list = source:values()
	elseif source.length then
		list = table.create(source.length, false)
	end
	if not make then
		return table.clone(list)
	end
	local out = table.create(#list)
	for i, v in ipairs(list) do
		out[i] = make(v or nil, i - 1)
	end
	return out
end

-- Objects. The order of their keys is kept beside those that are ever listed, since Luau does not have one.
local orders = setmetatable({}, { __mode = "k" })
function rt.ordered(t, keys)
	orders[t] = keys
	return t
end

local function keysOf(t)
	local known = orders[t]
	local out = {}
	if known then
		for _, k in ipairs(known) do
			if t[k] ~= nil then
				table.insert(out, k)
			end
		end
		return out
	end
	for k in pairs(t) do
		table.insert(out, k)
	end
	table.sort(out, function(a, b)
		return tostring(a) < tostring(b)
	end)
	return out
end

-- keys() and entries() are asked of objects and of arrays: Object.keys(x) and x.keys().
function rt.keys(t)
	if isArray(t) and #t > 0 then
		local out = table.create(#t)
		for i = 1, #t do
			out[i] = i - 1
		end
		return out
	end
	return keysOf(t)
end

function rt.values(t)
	local out = keysOf(t)
	for i, k in ipairs(out) do
		out[i] = t[k]
	end
	return out
end

function rt.entries(t)
	local out = {}
	if isArray(t) then
		for i, v in ipairs(t) do
			out[i] = { i - 1, v }
		end
		return out
	end
	for i, k in ipairs(keysOf(t)) do
		out[i] = { k, t[k] }
	end
	return out
end

--- A text that is the same for the same contents. Only for comparing: nothing reads it back.
function rt.json(v): string
	if type(v) ~= "table" then
		return tostring(v)
	end
	local out = {}
	if isArray(v) then
		for i, x in ipairs(v) do
			out[i] = rt.json(x)
		end
		return "[" .. table.concat(out, ",") .. "]"
	end
	for i, k in ipairs(keysOf(v)) do
		out[i] = `{k}:{rt.json(v[k])}`
	end
	return "{" .. table.concat(out, ",") .. "}"
end

function rt.fromEntries(list)
	local out, keys = {}, {}
	for _, e in ipairs(list) do
		if out[e[1]] == nil then
			table.insert(keys, e[1])
		end
		out[e[1]] = e[2]
	end
	return rt.ordered(out, keys)
end

function rt.assign(t, ...)
	for i = 1, select("#", ...) do
		local from = select(i, ...)
		if from then
			for k, v in pairs(from) do
				t[k] = v
			end
		end
	end
	return t
end

-- { ...a, b: c }. Keys that are given as null have to go, which a table cannot say by itself: rt.drop names them.
local DROP = {}
function rt.drop(...)
	return { [DROP] = { ... } }
end

function rt.spread(...)
	local out = {}
	for i = 1, select("#", ...) do
		local from = select(i, ...)
		if from then
			local gone = from[DROP]
			if gone then
				for _, k in ipairs(gone) do
					out[k] = nil
				end
			else
				for k, v in pairs(from) do
					out[k] = v
				end
			end
		end
	end
	return out
end

function rt.instanceof(v, class): boolean
	local at = if type(v) == "table" then getmetatable(v) else nil
	while at do
		if at == class then
			return true
		end
		local up = getmetatable(at)
		at = if up then up.__index else nil
	end
	return false
end

-- Maps and sets keep the order in which keys were added, and may grow while they are being looped over.
local Map = {}
Map.__index = Map
rt.Map = Map

function Map.new(list)
	local self = setmetatable({ size = 0, k = {}, v = {}, at = {}, n = 0 }, Map)
	if list then
		for _, e in ipairs(list) do
			self:set(e[1], e[2])
		end
	end
	return self
end

function Map:get(key)
	local i = self.at[key]
	if i then
		return self.v[i]
	end
	return nil
end

function Map:has(key): boolean
	return key ~= nil and self.at[key] ~= nil
end

function Map:set(key, value)
	local i = self.at[key]
	if not i then
		i = self.n + 1
		self.n = i
		self.k[i] = key
		self.at[key] = i
		self.size += 1
	end
	-- null is kept as false, so that "known to be none" differs from "not there".
	self.v[i] = if value == nil then false else value
	return self
end

-- Once most of what was in it is gone, the gaps go too. A loop that is still running goes on with the lists it began with.
local function tidy(self)
	if self.size == 0 then
		self.k, self.v, self.at, self.n = {}, if self.v then {} else nil, {}, 0
	elseif self.n > 64 and self.size * 4 < self.n then
		local k, v, at, n = {}, if self.v then {} else nil, {}, 0
		for i = 1, self.n do
			local key = self.k[i]
			if key ~= nil then
				n += 1
				k[n], at[key] = key, n
				if v then
					v[n] = self.v[i]
				end
			end
		end
		self.k, self.v, self.at, self.n = k, v, at, n
	end
end

local function remove(self, key): boolean
	local i = if key ~= nil then self.at[key] else nil
	if not i then
		return false
	end
	self.at[key] = nil
	self.k[i] = nil
	if self.v then
		self.v[i] = nil
	end
	self.size -= 1
	tidy(self)
	return true
end
Map.delete = remove

function Map:clear()
	self.k, self.v, self.at, self.n, self.size = {}, {}, {}, 0, 0
end

function Map:iter()
	local i, k, v = 0, self.k, self.v
	return function()
		while i < (if self.k == k then self.n else #k) do
			i += 1
			local key = k[i]
			if key ~= nil then
				return key, v[i]
			end
		end
		return nil
	end
end

function Map:keys()
	local out = {}
	for k in self:iter() do
		table.insert(out, k)
	end
	return out
end

function Map:values()
	local out = {}
	for _, v in self:iter() do
		table.insert(out, v)
	end
	return out
end

function Map:entries()
	local out = {}
	for k, v in self:iter() do
		table.insert(out, { k, v })
	end
	return out
end

local Set = {}
Set.__index = Set
rt.Set = Set

function Set.new(list)
	local self = setmetatable({ size = 0, k = {}, at = {}, n = 0 }, Set)
	if list then
		for _, v in ipairs(list) do
			self:add(v)
		end
	end
	return self
end

function Set:has(key): boolean
	return key ~= nil and self.at[key] ~= nil
end

function Set:add(key)
	if not self.at[key] then
		local i = self.n + 1
		self.n = i
		self.k[i] = key
		self.at[key] = i
		self.size += 1
	end
	return self
end
Set.delete = remove

function Set:clear()
	self.k, self.at, self.n, self.size = {}, {}, 0, 0
end

function Set:iter()
	local i, k = 0, self.k
	return function()
		while i < (if self.k == k then self.n else #k) do
			i += 1
			local key = k[i]
			if key ~= nil then
				return key
			end
		end
		return nil
	end
end

function Set:values()
	local out = {}
	for v in self:iter() do
		table.insert(out, v)
	end
	return out
end
Set.keys = Set.values

-- Regular expressions, as far as the simulation uses them: groups, choices, classes, anchors, and * + ? {n,m}.
-- Each pattern becomes functions that try to match from a place and call the next one with the place they reached.
local Re = {}
Re.__index = Re

local CLASS = { d = "%d", w = "[%w_]", s = "%s", D = "%D", W = "[^%w_]", S = "%S" }
local function compile(source: string, fold: boolean)
	local pos, groups = 1, 0
	local choice

	local function single(test)
		return function(s, i, caps, go)
			local c = string.sub(s, i, i)
			if c ~= "" and test(c) then
				return go(i + 1, caps)
			end
			return nil
		end
	end
	local function same(a: string)
		if fold then
			a = string.lower(a)
			return function(c)
				return string.lower(c) == a
			end
		end
		return function(c)
			return c == a
		end
	end

	local function class()
		local tests, negated = {}, false
		if string.sub(source, pos, pos) == "^" then
			negated = true
			pos += 1
		end
		while string.sub(source, pos, pos) ~= "]" do
			local c = string.sub(source, pos, pos)
			pos += 1
			if c == "\\" then
				local e = string.sub(source, pos, pos)
				pos += 1
				local set = CLASS[e]
				table.insert(tests, if set then function(v)
					return string.find(v, set) ~= nil
				end else same(e))
			elseif string.sub(source, pos, pos) == "-" and string.sub(source, pos + 1, pos + 1) ~= "]" then
				local high = string.sub(source, pos + 1, pos + 1)
				pos += 2
				table.insert(tests, function(v)
					return v >= c and v <= high
				end)
			else
				table.insert(tests, same(c))
			end
		end
		pos += 1
		return single(function(c)
			for _, t in tests do
				if t(c) then
					return not negated
				end
			end
			return negated
		end)
	end

	local function atom()
		local c = string.sub(source, pos, pos)
		pos += 1
		if c == "(" then
			local index = nil
			if string.sub(source, pos, pos + 1) == "?:" then
				pos += 2
			else
				groups += 1
				index = groups
			end
			local inner = choice()
			pos += 1 -- the closing bracket
			return function(s, i, caps, go)
				return inner(s, i, caps, function(j, got)
					if index then
						got = table.clone(got)
						got[index] = string.sub(s, i, j - 1)
					end
					return go(j, got)
				end)
			end
		elseif c == "[" then
			return class()
		elseif c == "." then
			return single(function(v)
				return v ~= "\n"
			end)
		elseif c == "^" then
			return function(_, i, caps, go)
				return if i == 1 then go(i, caps) else nil
			end
		elseif c == "$" then
			return function(s, i, caps, go)
				return if i == #s + 1 then go(i, caps) else nil
			end
		elseif c == "\\" then
			local e = string.sub(source, pos, pos)
			pos += 1
			if e == "b" then
				return function(s, i, caps, go)
					local before = i > 1 and string.find(string.sub(s, i - 1, i - 1), "[%w_]") ~= nil
					local after = i <= #s and string.find(string.sub(s, i, i), "[%w_]") ~= nil
					return if before ~= after then go(i, caps) else nil
				end
			end
			local set = CLASS[e]
			if set then
				return single(function(v)
					return string.find(v, set) ~= nil
				end)
			end
			return single(same(e))
		end
		return single(same(c))
	end

	local function sequence()
		local parts = {}
		while pos <= #source do
			local c = string.sub(source, pos, pos)
			if c == "|" or c == ")" then
				break
			end
			local one = atom()
			local q = string.sub(source, pos, pos)
			local least, most = nil, nil
			if q == "*" then
				least, most, pos = 0, math.huge, pos + 1
			elseif q == "+" then
				least, most, pos = 1, math.huge, pos + 1
			elseif q == "?" then
				least, most, pos = 0, 1, pos + 1
			elseif q == "{" then
				local a, comma, b, stop = string.match(source, "^{(%d+)(,?)(%d*)}()", pos)
				least = tonumber(a)
				most = if comma == "" then least elseif b == "" then math.huge else tonumber(b)
				pos = stop
			end
			if least then
				local low, high = least, most
				table.insert(parts, function(s, i, caps, go)
					local function try(count, at, got)
						if count < high then
							local far = one(s, at, got, function(j, more)
								if j == at then
									return nil
								end
								return try(count + 1, j, more)
							end)
							if far then
								return far
							end
						end
						return if count >= low then go(at, got) else nil
					end
					return try(0, i, caps)
				end)
			else
				table.insert(parts, one)
			end
		end
		return function(s, i, caps, go)
			local function run(k, at, got)
				local part = parts[k]
				if not part then
					return go(at, got)
				end
				return part(s, at, got, function(j, more)
					return run(k + 1, j, more)
				end)
			end
			return run(1, i, caps)
		end
	end

	function choice()
		local options = { sequence() }
		while string.sub(source, pos, pos) == "|" do
			pos += 1
			table.insert(options, sequence())
		end
		if #options == 1 then
			return options[1]
		end
		return function(s, i, caps, go)
			for _, o in options do
				local far = o(s, i, caps, go)
				if far then
					return far
				end
			end
			return nil
		end
	end

	return choice(), groups
end

local compiled = {}
function rt.re(source: string, flags: string?)
	flags = flags or ""
	local key = flags .. "/" .. source
	if not compiled[key] then
		local run = compile(source, string.find(flags, "i") ~= nil)
		compiled[key] = setmetatable({ run = run, all = string.find(flags, "g") ~= nil, known = {} }, Re)
	end
	return compiled[key]
end

--- The first match from a place on: where it begins, where it ends, and its groups.
function Re:first(s: string, from: number)
	for i = from, #s + 1 do
		local got = self.run(s, i, {}, function(j, caps)
			return { from = i, to = j - 1, caps = caps }
		end)
		if got then
			return got
		end
	end
	return nil
end

function Re:test(s: string?): boolean
	if s == nil then
		return false
	end
	local known = self.known[s]
	if known == nil then
		known = self:first(s, 1) ~= nil
		self.known[s] = known
	end
	return known
end

function Re:exec(s: string)
	local m = self:first(s, 1)
	if not m then
		return nil
	end
	-- [0] is the whole match in JavaScript, so it is [1] here, and the groups follow. Groups that took no part stay nil.
	local out = { string.sub(s, m.from, m.to) }
	for k, v in pairs(m.caps) do
		out[k + 1] = v
	end
	return out
end

-- Text.
local str = {}
rt.str = str

function str.slice(s: string, from: number?, to: number?): string
	local n = #s
	local a, b = from or 0, to or n
	if a < 0 then
		a = math.max(0, n + a)
	end
	if b < 0 then
		b = n + b
	end
	return string.sub(s, a + 1, b)
end

function str.indexOf(s: string, part: string): number
	return (string.find(s, part, 1, true) or 0) - 1
end

function str.includes(s: string, part: string): boolean
	return string.find(s, part, 1, true) ~= nil
end

function str.startsWith(s: string, part: string): boolean
	return string.sub(s, 1, #part) == part
end

function str.endsWith(s: string, part: string): boolean
	return part == "" or string.sub(s, -#part) == part
end

function str.trim(s: string): string
	return (string.match(s, "^%s*(.-)%s*$"))
end

function str.padStart(s: string, width: number, with: string?): string
	return string.rep(with or " ", width - #s) .. s
end

function str.replace(s: string, what: any, with: string): string
	if type(what) == "string" then
		local a, b = string.find(s, what, 1, true)
		return if a then string.sub(s, 1, a - 1) .. with .. string.sub(s, b + 1) else s
	end
	local out, from = "", 1
	while true do
		local m = what:first(s, from)
		if not m then
			break
		end
		out ..= string.sub(s, from, m.from - 1) .. with
		from = m.to + 1
		if m.to < m.from then -- an empty match: step over one letter
			out ..= string.sub(s, from, from)
			from += 1
		end
		if not what.all or from > #s then
			break
		end
	end
	return out .. string.sub(s, from)
end

function str.split(s: string, by: any)
	local out = {}
	if type(by) == "string" then
		return string.split(s, by)
	end
	local from = 1
	while from <= #s do
		local m = by:first(s, from)
		if not m or m.from > #s then
			break
		end
		table.insert(out, string.sub(s, from, m.from - 1))
		from = m.to + 1
	end
	table.insert(out, string.sub(s, from))
	return out
end

function str.match(s: string, re)
	if not re.all then
		return re:exec(s)
	end
	local out, from = {}, 1
	while from <= #s do
		local m = re:first(s, from)
		if not m then
			break
		end
		table.insert(out, string.sub(s, m.from, m.to))
		from = math.max(m.to, m.from) + 1
	end
	return if #out > 0 then out else nil
end

return rt
