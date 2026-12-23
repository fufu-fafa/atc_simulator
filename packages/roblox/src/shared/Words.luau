--!strict
-- What the desks can say to each other over the intercom. The words are fixed, so everybody may use them, also those who cannot chat.
-- {id} stands for the aircraft that is selected.

local Words = {}

local OWN: { [string]: { string } } = {
	radar = { "{id} is coming to you next.", "There is a gap behind {id}.", "Please hold the departures.", "Departures can go again.", "A lot of traffic is on its way." },
	tower = { "I need a bigger gap, please.", "Please send me {id}.", "{id} is too close behind the one ahead.", "The runway is blocked for a while.", "I can take more landings." },
	ground = { "The taxiways are full. Slower, please.", "{id} is next for the runway.", "{id} is in the way.", "The taxiways are clear again.", "Bring them on." },
}
local ALL = { "Yes.", "No.", "Wait a moment.", "Thank you!" }

--- Everything this desk can say, its own first.
function Words.of(desk: string): { string }
	local out = table.clone(OWN[desk] or {})
	return table.move(ALL, 1, #ALL, #out + 1, out)
end
--- One of them with the aircraft in it. nil if there is no such one, or if it needs an aircraft and none is given.
function Words.say(desk: string, n: number, id: string?): string?
	local s = Words.of(desk)[n]
	if not s or string.find(s, "{id}", 1, true) and not id then
		return nil
	end
	return (string.gsub(s, "{id}", id or ""))
end

return Words
