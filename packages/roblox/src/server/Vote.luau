--!nocheck
-- The vote by which a crew removes one of its own, in a crew room as well as in the tower. Anyone can start it, against anyone, the
-- host included. It passes as soon as only one person in the whole crew has not voted yes. That one is normally the player it is about, so
-- everyone else has to agree. Saying nothing is the same as no, and those who are away count like everybody else.
--
-- Everyone sees it in attributes:
--   on the crew's board:  Vote ("who|by|ends": two players' numbers, and when it is over in server time)
--   on a player:          Ballot ("yes" or "no"), VoteAgain (when they can start another one after one that has failed, in server time)

local Vote = {}
Vote.__index = Vote

--- How long the others have to vote, and how long one waits after a vote that has failed.
local VOTE_S, AGAIN_S = 30, 120
--- It takes a crew of three. With two, one could remove the other alone, and either can simply leave.
local LEAST = 3

--- board: where the crew's attributes are. crew(): everyone in it. passed(player): takes this one out of it. say(words): tells the crew.
function Vote.new(board: Instance, crew: () -> { Player }, passed: (Player) -> (), say: (string) -> ())
	return setmetatable({ board = board, crew = crew, passed = passed, say = say, who = nil, by = nil, ends = 0 }, Vote)
end

function Vote:start(by: Player, who: any)
	local crew, now = self.crew(), workspace:GetServerTimeNow()
	if self.who or #crew < LEAST or by == who or not table.find(crew, by) or not table.find(crew, who) or now < (by:GetAttribute("VoteAgain") or 0) then
		return
	end
	self.who, self.by, self.ends = who, by, now + VOTE_S
	by:SetAttribute("Ballot", "yes") -- whoever starts it is for it
	self.board:SetAttribute("Vote", `{who.UserId}|{by.UserId}|{self.ends}`)
	self:count()
end
function Vote:cast(player: Player, yes: any)
	if self.who and type(yes) == "boolean" and table.find(self.crew(), player) then
		player:SetAttribute("Ballot", if yes then "yes" else "no")
		self:count()
	end
end
--- Ends it without a result.
function Vote:stop()
	self.who, self.by = nil, nil
	self.board:SetAttribute("Vote", nil)
	for _, p in self.crew() do
		p:SetAttribute("Ballot", nil)
	end
end
--- Sees whether it is decided. To be called when someone has come or gone, and now and then because of the time.
function Vote:count()
	local who, by = self.who, self.by
	if not who then
		return
	end
	local crew, yes, no = self.crew(), 0, 0
	if #crew < LEAST or not table.find(crew, who) then
		self:stop()
		return
	end
	for _, p in crew do
		local said = p:GetAttribute("Ballot")
		if said == "yes" then
			yes += 1
		elseif said == "no" then
			no += 1
		end
	end
	if yes >= #crew - 1 then
		self:stop()
		self.passed(who)
		self.say(`{who.DisplayName} has been voted out.`)
	elseif no > 1 or workspace:GetServerTimeNow() >= self.ends then
		self:stop()
		by:SetAttribute("VoteAgain", workspace:GetServerTimeNow() + AGAIN_S)
		self.say(`The vote has failed. {who.DisplayName} stays.`)
	end
end

return Vote
