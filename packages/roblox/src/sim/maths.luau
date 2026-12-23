--!strict
--!optimize 2
--!native
-- Sine and the like that give the very same number on every device. Roblox takes its own from each system's library, and those differ in
-- the last digit. That is nothing for one player, but a crew's shift is worked out by every player's device for itself, and after half an
-- hour a last digit can decide whether an aircraft turns now or a moment later. These use only + - * / and roots, which are exact everywhere.
--
-- The methods and constants are those of fdlibm:
--   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
--   Developed at SunPro, a Sun Microsystems, Inc. business.
--   Permission to use, copy, modify, and distribute this software is freely granted, provided that this notice is preserved.

local maths = {}

local floor, sqrt, abs = math.floor, math.sqrt, math.abs
local PI, PI_LO, HALF_PI = 3.14159265358979311600e+00, 1.22464679914735317720e-16, 1.57079632679489655800e+00

-- Half pi in three pieces, so that taking away many of them loses nothing.
local PER_HALF_PI, HALF_1, HALF_2, HALF_2T = 6.36619772367581382433e-01, 1.57079632673412561417e+00, 6.07710050630396597660e-11, 2.02226624879595063154e-21

--- Of an angle within an eighth of a circle, given as x plus a tiny y.
local function sine(x: number, y: number): number
	local z = x * x
	local v = z * x
	local r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06 + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)))
	return x - ((z * (0.5 * y - v * r) - y) - v * -1.66666666666666324348e-01)
end
local function cosine(x: number, y: number): number
	local z = x * x
	local r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05 + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))))
	local hz = 0.5 * z
	local w = 1 - hz
	return w + (((1 - w) - hz) + (z * r - x * y))
end

--- Which quarter of the circle it is in, and what is left of the angle.
local function reduce(x: number): (number, number, number)
	local n = floor(x * PER_HALF_PI + 0.5)
	local t = x - n * HALF_1
	local w = n * HALF_2
	local r = t - w
	w = n * HALF_2T - ((t - r) - w)
	local y = r - w
	return n % 4, y, (r - y) - w
end

function maths.sin(x: number): number
	if abs(x) < 0.785 then
		return sine(x, 0)
	end
	local q, a, b = reduce(x)
	return if q == 0 then sine(a, b) elseif q == 1 then cosine(a, b) elseif q == 2 then -sine(a, b) else -cosine(a, b)
end

function maths.cos(x: number): number
	if abs(x) < 0.785 then
		return cosine(x, 0)
	end
	local q, a, b = reduce(x)
	return if q == 0 then cosine(a, b) elseif q == 1 then -sine(a, b) elseif q == 2 then -cosine(a, b) else sine(a, b)
end

function maths.tan(x: number): number
	return maths.sin(x) / maths.cos(x)
end

local function atan(x: number): number
	local sign = if x < 0 then -1 else 1
	x = abs(x)
	if x > 1e19 then
		return sign * HALF_PI
	end
	local high, low, near = 0, 0, false
	if x < 0.4375 then
		near = true
	elseif x < 0.6875 then
		high, low = 4.63647609000806093515e-01, 2.26987774529616870924e-17
		x = (2 * x - 1) / (2 + x)
	elseif x < 1.1875 then
		high, low = 7.85398163397448278999e-01, 3.06161699786838301793e-17
		x = (x - 1) / (x + 1)
	elseif x < 2.4375 then
		high, low = 9.82793723247329054082e-01, 1.39033110312309984516e-17
		x = (x - 1.5) / (1 + 1.5 * x)
	else
		high, low = 1.57079632679489655800e+00, 6.12323399573676603587e-17
		x = -1 / x
	end
	local z = x * x
	local w = z * z
	local s1 = z * (3.33333333333329318027e-01 + w * (1.42857142725034663711e-01 + w * (9.09088713343650656196e-02 + w * (6.66107313738753120669e-02 + w * (4.97687799461593236017e-02 + w * 1.62858201153657823623e-02)))))
	local s2 = w * (-1.99999999998764832476e-01 + w * (-1.11111104054623557880e-01 + w * (-7.69187620504482999495e-02 + w * (-5.83357013379057348645e-02 + w * -3.65315727442169155270e-02))))
	if near then
		return sign * (x - x * (s1 + s2))
	end
	return sign * (high - ((x * (s1 + s2) - low) - x))
end

function maths.atan2(y: number, x: number): number
	if y == 0 then
		return if x < 0 then PI else 0
	elseif x == 0 then
		return if y < 0 then -HALF_PI else HALF_PI
	end
	local z = atan(abs(y / x))
	if x > 0 then
		return if y < 0 then -z else z
	end
	return if y < 0 then (z - PI_LO) - PI else PI - (z - PI_LO)
end

local function ratio(t: number): number
	local p = t * (1.66666666666666657415e-01 + t * (-3.25565818622400915405e-01 + t * (2.01212532134862925881e-01 + t * (-4.00555345006794114027e-02 + t * (7.91534994289814532176e-04 + t * 3.47933107596021167570e-05)))))
	return p / (1 + t * (-2.40339491173441421878e+00 + t * (2.02094576023350569471e+00 + t * (-6.88283971605453293030e-01 + t * 7.70381505559019352791e-02))))
end

function maths.asin(x: number): number
	local a = abs(x)
	if a <= 0.5 then
		return x + x * ratio(x * x)
	end
	local t = (1 - a) * 0.5
	local s = sqrt(t)
	local r = HALF_PI - (2 * (s + s * ratio(t)) - 6.12323399573676603587e-17)
	return if x < 0 then -r else r
end

function maths.acos(x: number): number
	return HALF_PI - maths.asin(x)
end

local LN2_HI, LN2_LO = 6.93147180369123816490e-01, 1.90821492927058770002e-10

function maths.log(x: number): number
	local m, k = math.frexp(x) -- x = m * 2^k, with m from 0.5 to 1
	if m < 0.70710678118654752 then
		m *= 2
		k -= 1
	end
	local f = m - 1
	local s = f / (2 + f)
	local z = s * s
	local w = z * z
	local r = z * (6.666666666666735130e-01 + w * (2.857142874366239149e-01 + w * (1.818357216161805012e-01 + w * 1.479819860511658591e-01))) + w * (3.999999999940941908e-01 + w * (2.222219843214978396e-01 + w * 1.531383769920937332e-01))
	local half = 0.5 * f * f
	return k * LN2_HI - ((half - (s * (half + r) + k * LN2_LO)) - f)
end

function maths.exp(x: number): number
	local k = floor(1.44269504088896338700e+00 * x + 0.5)
	local hi, lo = x - k * LN2_HI, k * LN2_LO
	local r = hi - lo
	local t = r * r
	local c = r - t * (1.66666666666666019037e-01 + t * (-2.77777777770155933842e-03 + t * (6.61375632143793436117e-05 + t * (-1.65339022054652515390e-06 + t * 4.13813679705723846039e-08))))
	return math.ldexp(1 - ((lo - (r * c) / (2 - c)) - hi), k)
end

--- For a base above 0.
function maths.pow(x: number, y: number): number
	return if y == 1.5 then x * sqrt(x) else maths.exp(y * maths.log(x))
end

return maths
