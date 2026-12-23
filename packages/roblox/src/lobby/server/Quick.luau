--!nocheck
-- Quick join: one button, and whoever presses it soon has work. It looks for a crew room here where someone is missing at the desk they would like,
-- then for a shift that is going on in some tower without anyone there. If there is neither, it opens a room for them, which waits half a minute for
-- others and then leaves by itself. It has no crews of its own. A Roblox party stays together, so all of them have to fit.
--
-- What everybody may know is kept in an attribute, on a player:  Quick (is being taken somewhere)

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local Places = require(ATC.Places)
local Desks = require(script.Parent.Desks)
local Party = require(script.Parent.Party)
local People = require(script.Parent.People)
local Rooms = require(script.Parent.Rooms)
local Running = require(script.Parent.Running)
local Towers = require(script.Parent.Towers)

local Quick = {}

--- What someone works next: the first shift that they have not finished with a crew by these rules, or any once they have finished them all.
--- easy: only the ones to begin with.
local function shift(best: { [string]: number }, realistic: boolean, easy: boolean): string
	local all = {}
	for _, place in Places.list do
		for _, s in Places.crews(place) do
			if not easy or Rooms.EASY[s.id] then
				local name = `{place.id}|{s.id}`
				if not best[`{place.id}-crew{s.id}-{if realistic then "realistic" else "relaxed"}`] then
					return name
				end
				table.insert(all, name)
			end
		end
	end
	return all[math.random(#all)]
end

--- folder: where the remotes are. notice: tells a player something. rooms: what Rooms.new returns.
function Quick.new(folder: Folder, notice: RemoteEvent, rooms)
	local press = Instance.new("RemoteEvent")
	press.Name = "Quick"
	press.Parent = folder

	--- Someone who can be taken along: here, on their feet, in no crew room, and not on the way to somewhere.
	local function free(p: Player): boolean
		local human = p.Character and p.Character:FindFirstChildOfClass("Humanoid")
		return p.Parent ~= nil and human ~= nil and human.Health > 0 and not p:GetAttribute("Room") and not p:GetAttribute("Lesson") and not p:GetAttribute("Quick")
	end
	--- Who would work where in a running shift, by their numbers. nil if it is not for them. theirs: some of their party are there.
	local function posts(entry, group: { Player }, want: string?, easy: boolean, theirs: boolean?): { [number]: string }?
		local n, all = Running.count(entry)
		if all + #group > Rooms.MOST then
			return nil
		elseif not theirs and (entry.closed or not Desks.free(n, want) or easy and (entry.realistic or not Rooms.EASY[entry.id])) then
			return nil
		end
		for _, p in group do
			if table.find(entry.removed, p.UserId) then
				return nil
			end
		end
		local out = {}
		for p, desk in Desks.share(n, group, want) do
			out[p.UserId] = desk
		end
		return out
	end
	--- A tower for them, by its number, with their desks held. nil if there is none.
	local function tower(group: { Player }, want: string?, easy: boolean, theirs: string?): string?
		if theirs then
			-- One that others cannot join may not be in the list. A party gets in there all the same.
			local there = false
			local held = Running.hold(theirs, function(entry)
				there = true
				return posts(entry, group, want, easy, true)
			end)
			return if held or not there then theirs else nil
		end
		for _, t in Running.list() do
			local function who(entry)
				return posts(entry, group, want, easy)
			end
			if who(t.entry) and Running.hold(t.server, who) then
				return t.server
			end
		end
		return nil
	end

	local function say(group: { Player }, words: string)
		for _, p in group do
			if p.Parent then
				notice:FireClient(p, words)
			end
		end
	end
	--- Returns whether they are on their way to a tower. Otherwise they are in a crew room now, or nothing was free.
	local function seek(party: { Player }, group: { Player }, want: string?): boolean
		-- A group with someone in it who is new gets the first shifts, by the relaxed rules.
		local first, easy = People.of(group[1]), false
		for _, p in group do
			easy = easy or People.of(p).new
		end
		local room, server = rooms.with(party, group), nil
		if not room then
			local theirs = Party.tower(group[1])
			server = theirs and tower(group, want, easy, theirs)
			if not server then
				room = rooms.find(group, want, easy)
				server = if room then nil else tower(group, want, easy)
			end
		end
		local others = table.move(group, 2, #group, 1, {})
		if server then
			say(others, `{group[1].DisplayName} takes your party to the tower.`)
			Towers.join(group, server, function(why: string, again: boolean)
				for _, p in group do
					p:SetAttribute("Quick", nil)
				end
				say(group, if again then why .. " Please try again." else why)
			end)
			return true
		end
		if room then
			rooms.enter(room, group, want)
		else
			local realistic = first.realistic and not easy
			if not rooms.open(group, want, shift(first.best, realistic, easy), realistic) then
				say({ group[1] }, "All crew rooms are taken. Please try again in a moment.")
				return false
			end
		end
		say(others, `{group[1].DisplayName} has taken your party along.`)
		return false
	end
	press.OnServerEvent:Connect(function(player: Player, want)
		if want ~= nil and not table.find(Desks.LIST, want) or not free(player) then
			return
		end
		local party, group = Party.of(player), {}
		for _, p in party do
			if free(p) and #group < Rooms.MOST then
				table.insert(group, p)
			end
		end
		for _, p in group do
			p:SetAttribute("Quick", true)
		end
		local ok, away = pcall(seek, party, group, want)
		if not ok then
			warn(`Quick join did not work: {away}`)
			say({ player }, "That did not work. Please try again.")
		end
		if not ok or not away then
			for _, p in group do
				p:SetAttribute("Quick", nil)
			end
		end
	end)
end

return Quick
