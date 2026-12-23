--!nocheck
-- The lobby on the server: the terminal itself, and what players send. Who is in which crew, and when a crew leaves, is in Rooms.luau, and what
-- there is for those who are new in Lessons.luau.

local ReplicatedStorage = game:GetService("ReplicatedStorage")

local ATC = ReplicatedStorage:WaitForChild("ATC")
local LobbyModel = require(ATC.World.LobbyModel)
local Lessons = require(script.Parent.Lessons)
local Rooms = require(script.Parent.Rooms)

-- The place may come with the terminal in it, to be seen while editing. Where it does not, it is built now.
if not workspace:FindFirstChild("Terminal") then
	LobbyModel.build().Parent = workspace
end

local remotes = Instance.new("Folder")
remotes.Name = "Remotes"
Rooms.new(remotes)
Lessons.new(remotes, remotes.Notice)
remotes.Parent = ATC
