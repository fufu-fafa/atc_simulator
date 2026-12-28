--!nocheck
-- The light and the air: a clear day, the grey of a day with storms, fog, or the evening of a late shift.

local Lighting = game:GetService("Lighting")
local TweenService = game:GetService("TweenService")

local Sky = {}

local rgb = Color3.fromRGB
-- air and far: the colour of the air and of the horizon; a clear day takes the airport's own. cover, thick and cloud: the clouds.
-- lamps and windows: for the airport, see AirportModel.light.
Sky.MOODS = {
	day = { lamps = 0.08, clock = 15.2, bright = 2.6, ambient = rgb(92, 98, 106), outdoor = rgb(142, 148, 156), density = 0.2, offset = 0.05, glare = 0.1, haze = 0.6, exposure = 0.18, cover = 0.5, thick = 0.12, cloud = rgb(255, 255, 255) },
	storm = { lamps = 3, air = rgb(206, 207, 192), far = rgb(144, 149, 147), clock = 13.5, bright = 1.5, ambient = rgb(84, 90, 100), outdoor = rgb(112, 120, 132), density = 0.3, offset = 0.1, glare = 0, haze = 1.4, exposure = 0.05, cover = 0.86, thick = 0.95, cloud = rgb(124, 129, 134) },
	fog = { lamps = 4, air = rgb(255, 232, 206), far = rgb(255, 236, 214), clock = 9.5, bright = 1.2, ambient = rgb(104, 106, 108), outdoor = rgb(140, 142, 144), density = 0.56, offset = 0, glare = 0, haze = 3.2, exposure = 0.1, cover = 0.9, thick = 0.8, cloud = rgb(226, 226, 226) },
	evening = { lamps = 3, windows = rgb(112, 103, 84), air = rgb(255, 196, 140), far = rgb(246, 148, 92), clock = 17.75, bright = 2.2, ambient = rgb(88, 78, 82), outdoor = rgb(128, 112, 112), density = 0.27, offset = 0.1, glare = 0.8, haze = 1.7, exposure = 0.25, cover = 0.55, thick = 0.35, cloud = rgb(255, 206, 176) },
	night = { lamps = 3.2, windows = rgb(80, 73, 58), air = rgb(46, 54, 78), far = rgb(40, 46, 66), clock = 20.2, bright = 0.7, ambient = rgb(58, 64, 84), outdoor = rgb(52, 60, 86), density = 0.24, offset = 0.1, glare = 0, haze = 0.8, exposure = 0.45, cover = 0.45, thick = 0.2, cloud = rgb(96, 104, 126) },
}

--- Which of them suits a shift.
function Sky.moodOf(_kind: string, data): string
	if data.fog or data.visibilityNm then
		return "fog"
	elseif data.storms then
		return "storm"
	elseif data.name == "Midnight wave" or data.name == "Over the ocean" or string.find(data.brief[1] or "", "tonight", 1, true) then
		return "night"
	elseif data.name == "Mudik peak" or data.name == "Heavy evening" or data.name == "Rush hour" then
		return "evening"
	end
	return "day"
end

local function child(parent: Instance, class: string)
	local c = parent:FindFirstChildOfClass(class)
	if not c then
		c = Instance.new(class)
		c.Parent = parent
	end
	return c
end

--- Sets it at once, or lets it change over some seconds. haze: the colour of the air at this airport.
function Sky.set(mood: string, haze: Color3, seconds: number?)
	local m = Sky.MOODS[mood] or Sky.MOODS.day
	local air = m.air or haze:Lerp(rgb(236, 238, 240), 0.35)
	local far = m.far or air:Lerp(rgb(236, 238, 240), 0.4)
	local all = {
		[Lighting] = { ClockTime = m.clock, Brightness = m.bright, Ambient = m.ambient, OutdoorAmbient = m.outdoor, ExposureCompensation = m.exposure },
		[child(Lighting, "Atmosphere")] = { Density = m.density, Offset = m.offset, Glare = m.glare, Haze = m.haze, Color = air, Decay = far },
		[child(workspace.Terrain, "Clouds")] = { Cover = m.cover, Density = m.thick, Color = m.cloud },
	}
	for what, goal in all do
		if seconds and seconds > 0 then
			TweenService:Create(what, TweenInfo.new(seconds, Enum.EasingStyle.Sine, Enum.EasingDirection.InOut), goal):Play()
		else
			for k, v in goal do
				what[k] = v
			end
		end
	end
end

--- What stays the same whatever the weather.
function Sky.prepare()
	Lighting.GeographicLatitude = -6
	Lighting.EnvironmentDiffuseScale = 1
	Lighting.EnvironmentSpecularScale = 0.7
	Lighting.GlobalShadows = true
	Lighting.ShadowSoftness = 0.3
	Lighting.FogEnd = 1e6
	local sky = child(Lighting, "Sky")
	sky.SunAngularSize, sky.MoonAngularSize = 7, 8
	local bloom = child(Lighting, "BloomEffect")
	bloom.Intensity, bloom.Size, bloom.Threshold = 0.35, 18, 1.6
	local rays = child(Lighting, "SunRaysEffect")
	rays.Intensity, rays.Spread = 0.04, 0.6
	local depth = Lighting:FindFirstChildOfClass("DepthOfFieldEffect")
	if depth then
		depth.Enabled = false -- the runways far away are what everyone looks at
	end
end

return Sky
