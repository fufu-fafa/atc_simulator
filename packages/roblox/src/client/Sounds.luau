--!nocheck
-- Short tones for the radio and for warnings, a quiet hum in the room, and the crews' voices. The tones are made from a sound that comes
-- with Roblox; the voices are Roblox's own text to speech, sent through a filter so that they sound like a radio.

local SoundService = game:GetService("SoundService")
local ATC = game:GetService("ReplicatedStorage"):WaitForChild("ATC")
local str = require(ATC.Sim.rt).str

local Sounds = {}
Sounds.__index = Sounds
Sounds.MODES = { "on", "voices", "off" }

local TICK = "rbxasset://sounds/volume_slider.ogg"
local HUM = "rbxassetid://9112825488" -- Machine Room 4 (SFX), courtesy of Pro Sound Effects
--- How many messages Roblox lets a player hear in a minute: 1, and 6 for everyone in the game.
local EACH_S = 10.5

local function wire(from: Instance, to: Instance)
	local w = Instance.new("Wire")
	w.SourceInstance, w.TargetInstance = from, to
	w.Parent = to
end

function Sounds.new()
	local folder = Instance.new("Folder")
	folder.Name = "Radio"
	folder.Parent = SoundService
	local out = Instance.new("AudioDeviceOutput")
	out.Parent = folder
	local self = setmetatable({ mode = "on", folder = folder, out = out, ticks = {}, last = -math.huge, waiting = nil }, Sounds)
	for i = 1, 5 do
		local p = Instance.new("AudioPlayer")
		p.Asset = TICK
		p.Parent = folder
		wire(p, out)
		self.ticks[i] = p
	end
	local hum = Instance.new("AudioPlayer")
	hum.Asset, hum.Looping, hum.Volume = HUM, true, 0.05
	hum.Parent = folder
	wire(hum, out)
	self.hum = hum
	-- The radio: only the middle of the voice comes through, a little rough.
	local band = Instance.new("AudioFilter")
	band.FilterType, band.Frequency, band.Q = Enum.AudioFilterType.Bandpass, 1700, 0.7
	band.Parent = folder
	local rough = Instance.new("AudioDistortion")
	rough.Level = 0.25
	rough.Parent = folder
	wire(band, rough)
	wire(rough, out)
	self.band = band
	return self
end

function Sounds:set(mode: string)
	self.mode = mode
	if mode == "off" then
		self.hum:Stop()
	elseif not self.hum.IsPlaying then
		self.hum:Play()
	end
end
function Sounds:next(): string
	local i = table.find(Sounds.MODES, self.mode) or 1
	self:set(Sounds.MODES[i % #Sounds.MODES + 1])
	return self.mode
end

--- pattern: { { after, speed, volume } }
function Sounds:tones(pattern)
	if self.mode == "off" then
		return
	end
	for i, t in pattern do
		local p = self.ticks[(i - 1) % #self.ticks + 1]
		task.delay(t[1], function()
			p.PlaybackSpeed, p.Volume, p.TimePosition = t[2], t[3], 0
			p:Play()
		end)
	end
end
function Sounds:checkIn()
	self:tones({ { 0, 1.5, 0.5 } })
end
function Sounds:sent()
	self:tones({ { 0, 0.8, 0.35 } })
end
function Sounds:amber()
	self:tones({ { 0, 1.15, 1 }, { 0.22, 1.15, 1 } })
end
function Sounds:red()
	self:tones({ { 0, 2, 1.6 }, { 0.15, 1.4, 1.6 }, { 0.3, 2, 1.6 }, { 0.45, 1.4, 1.6 } })
end

--- A crew says something. Each has a voice of its own, and there is time for one message every ten seconds.
function Sounds:say(callsign: string, text: string)
	if self.mode ~= "voices" or os.clock() - self.last < EACH_S then
		return
	end
	self.last = os.clock()
	local n = 0
	for i = 1, #callsign do
		n = n * 31 + string.byte(callsign, i)
	end
	task.spawn(function()
		local ok, err = pcall(function()
			local v = Instance.new("AudioTextToSpeech")
			v.VoiceId, v.Speed, v.Pitch, v.Volume = tostring(n % 8 + 1), 1.15, (n // 8) % 5 - 2, 1.6
			v.AutoLocalize = false
			v.Text = string.sub(str.replace(text, "°", ""), 1, 280)
			v.Parent = self.folder
			wire(v, self.band)
			if v:LoadAsync() == Enum.AssetFetchStatus.Success and self.mode == "voices" then
				v:Play()
				v.Ended:Wait()
			end
			v:Destroy()
		end)
		if not ok and not self.told then
			self.told = true
			warn(`No voices: {err}`)
		end
	end)
end

return Sounds
