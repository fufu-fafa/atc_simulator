--!nocheck
-- What stands over everyone's head: their name, and their rank below it (see Ranks.luau). Roblox's own names make room for it.

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local ATC = ReplicatedStorage:WaitForChild("ATC")
local Ranks = require(ATC.Ranks)
local Ui = require(script.Parent.Ui)

local Tags = {}

--- parent: the PlayerGui itself, not a folder in it. Roblox empties those when a player starts again.
function Tags.new(parent: Instance)
	local tags = {}
	local function meet(p: Player)
		local gui = Ui.make("BillboardGui", { Name = "Tag", Size = UDim2.fromOffset(240, 40), StudsOffsetWorldSpace = Vector3.new(0, 1.9, 0), MaxDistance = 90, LightInfluence = 0, Enabled = false, ResetOnSpawn = false }, parent)
		tags[p] = gui
		local function line(y: number, size: number, font: Font)
			return Ui.make("TextLabel", { Position = UDim2.fromOffset(0, y), Size = UDim2.new(1, 0, 0, size + 4), TextSize = size, FontFace = font, TextXAlignment = Enum.TextXAlignment.Center, TextStrokeTransparency = 0.55, TextTruncate = Enum.TextTruncate.AtEnd }, gui)
		end
		line(0, 17, Ui.bold).Text = p.DisplayName
		local rank = line(20, 14, Ui.bold)
		local function draw()
			local r = Ranks.of(p:GetAttribute("Points") or 0)
			Ui.set(rank, { Text = r.name, TextColor3 = r.color })
		end
		p:GetAttributeChangedSignal("Points"):Connect(draw)
		draw()
		local function wear(character: Model)
			local head, human = character:WaitForChild("Head", 30), character:WaitForChild("Humanoid", 30)
			if head and human and p.Character == character then
				human.DisplayDistanceType = Enum.HumanoidDisplayDistanceType.None
				gui.Adornee, gui.Enabled = head, true
			end
		end
		p.CharacterAdded:Connect(wear)
		if p.Character then
			wear(p.Character)
		end
	end
	for _, p in Players:GetPlayers() do
		task.spawn(meet, p)
	end
	Players.PlayerAdded:Connect(meet)
	Players.PlayerRemoving:Connect(function(p: Player)
		if tags[p] then
			tags[p]:Destroy()
			tags[p] = nil
		end
	end)
end

return Tags
