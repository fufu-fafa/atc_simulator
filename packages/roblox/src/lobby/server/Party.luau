--!nocheck
-- Roblox's parties: players who got together in the Roblox app before they came here. They stay together, so whatever one of them joins, the others
-- join as well.

local SocialService = game:GetService("SocialService")

local Party = {}

--- Everyone of this player's party who is in this lobby, the player first. Without a party, only the player.
function Party.of(player: Player): { Player }
	local out = { player }
	if player.PartyId ~= "" then
		for _, p in SocialService:GetPlayersByPartyId(player.PartyId) do
			if p ~= player then
				table.insert(out, p)
			end
		end
	end
	return out
end

--- The tower that another one of the party is in, by the number of its server. nil if there is none.
function Party.tower(player: Player): string?
	if player.PartyId == "" then
		return nil
	end
	local ok, list = pcall(function()
		return SocialService:GetPartyAsync(player.PartyId)
	end)
	for _, m in if ok then list else {} do
		if m.UserId ~= player.UserId and m.PlaceId ~= game.PlaceId and (m.PrivateServerId or "") ~= "" then
			return m.PrivateServerId
		end
	end
	return nil
end

return Party
