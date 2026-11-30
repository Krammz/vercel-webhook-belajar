-- kiriminfo.lua
-- Kirim info dari game ke Discord lewat Bypass, bentuknya RAPI (embed),
-- bukan teks acak. Contoh yang dikirim: Nama, Uang, Tempat.
-- Taruh file ini di folder monetloader, pisah dari wbk.lua.
-- Sebelum pakai: buat dulu Bypass-nya pakai /biyapas di Discord,
-- lalu isi BYPASS_ID di bawah dengan nomor Bypass kamu (1, 2, 3, ...).

require 'lib.moonloader'

local BYPASS_ID = 1

local function kirimData(nama, uang, tempat)
    local http = require("socket.http")
    local ltn12 = require("ltn12")
    local payload = string.format(
        '{"key":"belajar123","action":"kirim","id":%d,"data":{"Nama":"%s","Uang":"$%d","Tempat":"%s"}}',
        BYPASS_ID, nama, uang, tempat
    )
    local resp = {}
    local _, code = http.request{
        url = "https://vercel-webhook-belajar.vercel.app/api/bypass",
        method = "POST",
        headers = {
            ["Content-Type"] = "application/json",
            ["Content-Length"] = tostring(#payload)
        },
        source = ltn12.source.string(payload),
        sink = ltn12.sink.table(resp)
    }
    local body = table.concat(resp)
    if code == 200 and body:find('"ok":true') then
        sampAddChatMessage("{00FF00}[Bypass] Info sudah dikirim ke Discord.", -1)
    else
        sampAddChatMessage("{FF0000}[Bypass] Gagal kirim! Bypass " .. BYPASS_ID .. " mungkin sudah hilang, buat lagi pakai /biyapas.", -1)
    end
end

function main()
    while not isSampAvailable() do wait(300) end
    sampRegisterChatCommand("kiriminfo", function()
        local ok, pid = sampGetPlayerIdByCharHandle(PLAYER_PED)
        local nama = ok and sampGetPlayerNickname(pid) or "tidak tahu"
        local uang = 0
        if sampGetPlayerMoney then uang = sampGetPlayerMoney(pid) end
        local x, y, z = getCharCoordinates(PLAYER_PED)
        local tempat = getGxtText(getNameOfZone(x, y, z))
        kirimData(nama, uang, tempat)
    end)
    while true do wait(0) end
end
