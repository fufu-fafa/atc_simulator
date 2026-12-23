--!nocheck
-- The best crew at each shift in the last seven days, for the boards in the terminal (see Best.luau). Everyone finds them in the attributes of
-- ATC.Best:  "cgk_4_relaxed" = "4650|Anna, Ben and Cem"

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local Best = require(script.Parent.Best)

local Records = {}
local EVERY_S = 60

local function both(names: { string }): string
	return if #names < 2 then names[1] or "" else table.concat(names, ", ", 1, #names - 1) .. " and " .. names[#names]
end

function Records.new()
	local board = Instance.new("Configuration")
	board.Name = "Best"
	board.Parent = ATC
	task.spawn(function()
		while true do
			local all = Best.all()
			for key in if all then board:GetAttributes() else {} do
				if not all[key] then
					board:SetAttribute(key, nil) -- more than a week ago
				end
			end
			for key, b in all or {} do
				board:SetAttribute(key, `{b.total}|{both(b.names)}`)
			end
			task.wait(EVERY_S)
		end
	end)
end

return Records
