--!nocheck
-- The crew by name, in a crew room as well as in the tower: who works where, who is the host, and for each of them a button that starts a vote to
-- remove them. While there is such a vote, a card says what it is about and takes this player's answer (the rules are in Vote.luau on the server).

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local TowerModel = require(ATC.World.TowerModel)
local Ui = require(script.Parent.Ui)

local C = Ui.C
local me = Players.LocalPlayer
local Crew = {}

--- It takes this many for a vote.
local LEAST = 3
--- How high a name in the list is, and how wide a card.
local ROW, CARD = 42, if Ui.compact then 400 else 460
Crew.COLORS, Crew.NAMES = {}, {}
for _, d in TowerModel.DESKS do
	Crew.COLORS[d.id] = d.color
	Crew.NAMES[d.id] = d.title:sub(1, 1) .. d.title:sub(2):lower()
end

local function left(until_: number?): number
	return math.max(0, (until_ or 0) - workspace:GetServerTimeNow())
end
Crew.left = left
--- In the order in which they came.
function Crew.sort(list: { Player }): { Player }
	table.sort(list, function(a, b)
		return (a:GetAttribute("Since") or math.huge) < (b:GetAttribute("Since") or math.huge)
	end)
	return list
end
--- What to call a player here.
function Crew.name(p: Player?): string
	return if p == me then "you" elseif p then p.DisplayName else "someone"
end

--- The list, `wide` across and as high as it has to be. on: board() has the crew's attributes, members() is everyone in it, about(player) says what
--- stands below a name, remove(player) starts a vote. Returns what brings it up to date, and the frame it is in.
function Crew.list(parent: Instance, wide: number, on): (() -> (), Frame)
	local box = Ui.make("Frame", { Size = UDim2.fromOffset(wide, 0), AutomaticSize = Enum.AutomaticSize.Y, BackgroundTransparency = 1 }, parent)
	Ui.list(box, 2)
	local rows = {}
	local function row(i: number)
		local r = { who = nil }
		r.frame = Ui.make("Frame", { Size = UDim2.new(1, 0, 0, ROW), BackgroundTransparency = 1, LayoutOrder = i }, box)
		r.dot = Ui.frame(r.frame, 2, 9, 10, 10)
		Ui.corner(r.dot, 5)
		r.edge = Ui.stroke(r.dot, C.soft, 1.5)
		r.name = Ui.label(r.frame, 22, 2, wide - 24, 22, { TextSize = 16, FontFace = Ui.bold, TextTruncate = Enum.TextTruncate.AtEnd })
		r.about = Ui.label(r.frame, 22, 22, wide - 24, 17, { TextSize = 13, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
		r.vote = Ui.button(r.frame, "Vote to remove", { AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, 0, 0, 5), Size = UDim2.fromOffset(116, 32), TextSize = 14 }, function()
			on.remove(r.who)
		end)
		return r
	end
	local note = Ui.make("TextLabel", { Size = UDim2.new(1, 0, 0, 20), TextSize = 13, TextColor3 = C.soft, LayoutOrder = 99 }, box)
	return function()
		local board, list = on.board(), Crew.sort(on.members())
		local vote, host, wait = board and board:GetAttribute("Vote"), board and board:GetAttribute("Host"), left(me:GetAttribute("VoteAgain"))
		for i = 1, math.max(#list, #rows) do
			local p = list[i]
			local r = rows[i]
			if p and not r then
				r = row(i)
				rows[i] = r
			end
			r.who = p
			Ui.set(r.frame, { Visible = p ~= nil })
			if p then
				local can = #list >= LEAST and p ~= me
				local color = Crew.COLORS[p:GetAttribute("Desk")]
				Ui.set(r.dot, { BackgroundColor3 = color or C.paper, BackgroundTransparency = if color then 0 else 1 })
				Ui.set(r.edge, { Color = color or C.soft })
				Ui.set(r.name, { Text = if p == me then `{p.DisplayName} (you)` else p.DisplayName, Size = UDim2.fromOffset(wide - (if can then 144 else 24), 22) })
				Ui.set(r.about, { Text = on.about(p) .. (if p.UserId == host then ", host" else ""), Size = UDim2.fromOffset(wide - (if can then 144 else 24), 17) })
				r.vote:show(can)
				r.vote:enable(vote == nil and wait == 0)
			end
		end
		local waits = wait > 0 and #list >= LEAST
		Ui.set(note, { Visible = waits, Text = if waits then `You can start another vote in {Ui.clock(math.ceil(wait))}.` else "" })
	end, box
end

--- A card for something that all of them have to know now, with up to two buttons. It goes into the column at the top of the screen.
function Crew.card(parent: Instance, color: Color3, order: number, buttons: { { any } })
	local card = Ui.make("Frame", { Size = UDim2.fromOffset(CARD, 84), BackgroundColor3 = C.paper, Active = true, Visible = false, LayoutOrder = order }, parent)
	Ui.corner(card, 10)
	Ui.stroke(card, color, 2)
	local out = { frame = card, buttons = {} }
	local x = CARD - 12
	for i = #buttons, 1, -1 do
		local wide = buttons[i][2]
		x -= wide
		out.buttons[i] = Ui.button(card, buttons[i][1], { Position = UDim2.fromOffset(x, 23), Size = UDim2.fromOffset(wide, 38), TextSize = 15 }, buttons[i][3])
		x -= 8
	end
	out.title = Ui.label(card, 16, 10, x - 20, 40, { TextSize = 16, FontFace = Ui.bold, TextWrapped = true })
	out.words = Ui.label(card, 16, 54, x - 20, 20, { TextSize = 14, TextColor3 = C.soft, TextTruncate = Enum.TextTruncate.AtEnd })
	--- Without buttons, the words have the whole card.
	function out.wide(on: boolean)
		local w = if on then CARD - 32 else x - 20
		Ui.set(out.title, { Size = UDim2.fromOffset(w, 40) })
		Ui.set(out.words, { Size = UDim2.fromOffset(w, 20) })
	end
	return out
end

--- The vote that is going on. on: board(), members(), ballot(yes). Returns what brings it up to date.
function Crew.ballot(parent: Instance, on): () -> ()
	local card = Crew.card(parent, C.amber, 1, {
		{ "Yes", 62, function()
			on.ballot(true)
		end },
		{ "No", 62, function()
			on.ballot(false)
		end },
	})
	return function()
		local board = on.board()
		local vote = board and board:GetAttribute("Vote")
		Ui.set(card.frame, { Visible = vote ~= nil })
		if not vote then
			return
		end
		local v = string.split(vote, "|")
		local who, by = Players:GetPlayerByUserId(tonumber(v[1])), Players:GetPlayerByUserId(tonumber(v[2]))
		local list, yes = on.members(), 0
		for _, p in list do
			if p:GetAttribute("Ballot") == "yes" then
				yes += 1
			end
		end
		local mine, asks = me:GetAttribute("Ballot"), by ~= me
		Ui.set(card.title, { Text = if not asks then `You want to remove {Crew.name(who)} from the crew.` else `{if by then by.DisplayName else "Someone"} wants to remove {Crew.name(who)} from the crew. Do you agree?` })
		Ui.set(card.words, { Text = `{yes} of {#list - 1} votes, {math.ceil(left(tonumber(v[3])))} s left` })
		card.wide(not asks)
		for i, b in card.buttons do
			b:show(asks)
			b:style(if mine == (if i == 1 then "yes" else "no") then "on" else "plain")
		end
	end
end

return Crew
