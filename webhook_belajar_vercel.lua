-- webhook_belajar_vercel.lua
-- Contoh Lua (MoonLoader) untuk belajar Vercel
-- Lua TIDAK kirim langsung ke Discord lagi.
-- Lua kirim ke Vercel dulu, Vercel yang teruskan ke Discord.
-- Alur: Jalur 2 ke Vercel -> kalau OK -> Jalur 1 ke Vercel
--
-- GANTI 2 INI DENGAN MILIKMU SENDIRI:
-- 1. VERCEL_URL = URL project Vercel kamu setelah deploy
-- 2. SHARED_KEY = sama seperti SHARED_KEY di Vercel

require 'lib.moonloader'

local VERCEL_URL = "https://nama-project-kamu.vercel.app/api/ifbqigtgrx"
local SHARED_KEY = "belajar123"

local function postKeVercel(step, pesan)
    local ok, hasil = pcall(function()
        local requests = require("requests")
        local payload = string.format('{"step":"%s","key":"%s","pesan":"%s"}', step, SHARED_KEY, pesan or "")
        local res = requests.post{
            url = VERCEL_URL,
            headers = { ["Content-Type"] = "application/json" },
            data = payload,
            timeout = 5
        }
        -- requests di MoonLoader tidak selalu mengembalikan body dengan mudah,
        -- jadi di contoh belajar ini kita anggap terkirim kalau tidak error.
        -- Untuk belajar yang lebih dalam, cek res dan log di Vercel.
        return true
    end)
    return ok and hasil
end

function main()
    while not isSampAvailable() do wait(300) end
    sampAddChatMessage("{00FF00}[Vercel] Aktif. Ketik /tesvercel untuk coba Jalur 2 -> Jalur 1.", -1)

    sampRegisterChatCommand("tesvercel", function()
        lua_thread.create(function()
            sampAddChatMessage("{00FF00}[Vercel] Membuka Jalur 2 ke Vercel...", -1)
            local jalur2Ok = postKeVercel("jalur2", "Tes Jalur 2")
            if not jalur2Ok then
                sampAddChatMessage("{FF0000}[Vercel] Jalur 2 gagal. Jalur 1 tidak dibuka.", -1)
                return
            end
            sampAddChatMessage("{00FF00}[Vercel] Jalur 2 OK. Sekarang buka Jalur 1...", -1)
            local jalur1Ok = postKeVercel("jalur1", "Halo dari Jalur 1 lewat Vercel!")
            if jalur1Ok then
                sampAddChatMessage("{00FF00}[Vercel] Jalur 1 terkirim. Cek Discord kamu.", -1)
            else
                sampAddChatMessage("{FF0000}[Vercel] Jalur 1 gagal.", -1)
            end
        end)
    end)

    while true do wait(0) end
end
