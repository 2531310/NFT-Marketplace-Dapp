import { useState } from "react";
import { ethers } from "ethers";
import { ABI } from "./abi";
import "./App.css";

const CONTRACT_ADDRESS = "0x15D42Cd0Af883836A081FB55F78e429C0D7C2415";
const IPFS_GATEWAY = "https://ipfs.io/ipfs/";

function App() {
    const [provider, setProvider] = useState(null);
    const [accounts, setAccounts] = useState([]);
    const [account, setAccount] = useState("");
    const [contract, setContract] = useState(null);

    const [name, setName] = useState("");
    const [imageFile, setImageFile] = useState(null);
    const [preview, setPreview] = useState(null);
    const [nfts, setNfts] = useState([]);

    const [status, setStatus] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const isConnected = !!account;    
    const [isMinting, setIsMinting] = useState(false);
    const canMint = account && imageFile && !isMinting;

    /* ================= KẾT NỐI VÍ ================= */
    async function connectWallet() {
        if (!window.ethereum) {
            alert("Vui lòng cài đặt MetaMask");
            return;
        }

        setStatus("Đang kết nối ví...");
        const provider = new ethers.BrowserProvider(window.ethereum);
        const accounts = await window.ethereum.request({
            method: "eth_requestAccounts"
        });

        setProvider(provider);
        setAccounts(accounts);
        setAccount(accounts[0]);

        await initContract(provider, accounts[0]);
        setStatus("Đã kết nối ví thành công");
    }

    async function initContract(provider, address) {
        const signer = await provider.getSigner(address);
        const nftContract = new ethers.Contract(
            CONTRACT_ADDRESS,
            ABI,
            signer
        );

        setContract(nftContract);
        await loadNFTsByOwner(nftContract, address);
    }

    /* ================= LOAD NFT ================= */
    async function loadNFTsByOwner(nftContract, owner) {
        if (!nftContract || !owner) return;

        setStatus("Đang tải danh sách NFT...");
        const items = [];

        try {
            const total = await nftContract.tokenCounter();

            for (let tokenId = 0; tokenId < total; tokenId++) {
                try {
                    const tokenOwner = await nftContract.ownerOf(tokenId);
                    if (tokenOwner.toLowerCase() !== owner.toLowerCase()) continue;

                    const uri = await nftContract.tokenURI(tokenId);
                    if (!uri || uri.includes("undefined")) continue;

                    const metadataURL = uri.replace("ipfs://", IPFS_GATEWAY);
                    const res = await fetch(metadataURL);
                    if (!res.ok) continue;

                    const metadata = await res.json();
                    if (!metadata.image) continue;

                    const imageURL = metadata.image.replace(
                        "ipfs://",
                        IPFS_GATEWAY
                    );

                    items.push({
                        id: tokenId,
                        name: metadata.name || `NFT #${tokenId}`,
                        image: imageURL
                    });
                } catch {
                    continue;
                }
            }

            setNfts(items);
            setStatus(`Đã tải ${items.length} NFT`);
        } catch (err) {
            console.error(err);
            setStatus("Không thể tải NFT");
        }
    }

    /* ================= PINATA ================= */
    async function uploadToPinata(file) {
        const formData = new FormData();
        formData.append("file", file);

        const res = await fetch(
            "https://api.pinata.cloud/pinning/pinFileToIPFS",
            {
                method: "POST",
                headers: {
                    pinata_api_key: import.meta.env.VITE_PINATA_API_KEY,
                    pinata_secret_api_key: import.meta.env.VITE_PINATA_SECRET_KEY
                },
                body: formData
            }
        );

        if (!res.ok) return null;

        const data = await res.json();

        return {
            hash: data.IpfsHash,
            filename: file.name 
        };
    }


    async function uploadJSONToPinata(jsonData, imageFileName) {
        const jsonFileName = imageFileName.replace(/\.[^/.]+$/, ".json");

        const body = {
            pinataMetadata: {
                name: jsonFileName
            },
            pinataContent: jsonData
        };

        const res = await fetch(
            "https://api.pinata.cloud/pinning/pinJSONToIPFS",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    pinata_api_key: import.meta.env.VITE_PINATA_API_KEY,
                    pinata_secret_api_key: import.meta.env.VITE_PINATA_SECRET_KEY
                },
                body: JSON.stringify(body)
            }
        );

        if (!res.ok) return null;
        return (await res.json()).IpfsHash;
    }


    /* ================= MINT NFT ================= */
    async function mintNFT() {
        if (!contract || !imageFile || !name) return;

        try {
            setIsMinting(true);
            setStatus("Đang tải ảnh lên IPFS...");

            const imageResult = await uploadToPinata(imageFile);
            if (!imageResult) throw new Error("Upload ảnh thất bại");

            const imageCID = imageResult.hash;
            const imageFileName = imageResult.filename;

            setStatus("Đang tạo metadata...");

            const metadata = {
                name,
                description: "NFT được mint từ ứng dụng React",
                image: `ipfs://${imageCID}`
            };

            const metadataCID = await uploadJSONToPinata(
                metadata,
                imageFileName
            );

            if (!metadataCID) throw new Error("Upload metadata thất bại");

            setStatus("Đang mint NFT...");
            const tx = await contract.mint(`ipfs://${metadataCID}`);
            await tx.wait();

            setStatus("Mint NFT thành công");

            setImageFile(null);
            setPreview(null);
            setName("");

            await loadNFTsByOwner(contract, account);

        } catch (err) {
            console.error(err);
            setStatus("Mint NFT thất bại ❌");
        } finally {
            setIsMinting(false);
        }
    }



    /* ================= UI ================= */
    function handleFileChange(e) {
        const file = e.target.files[0];
        if (!file) return;

        setImageFile(file);
        setPreview(URL.createObjectURL(file));

        // Nếu chưa nhập tên NFT thì lấy tên file (bỏ đuôi)
        if (!name) {
            setName(file.name.replace(/\.[^/.]+$/, ""));
        }
    }

    return (
        <div style={{ padding: 30 }}>
            <h1 style={{ textAlign: "center", marginBottom: 30 }}>
                NFT Marketplace DApp
            </h1>

            {/* ===== HÀNG TRÊN ===== */}
            <div className="mint-layout">
                {/* ===== WALLET ===== */}
                <div className="card">
                    <h2>Kết nối ví</h2>

                    {!account ? (
                        <button className="btn-wallet" onClick={connectWallet}>
                            Kết nối MetaMask
                        </button>
                    ) : (
                        <>
                            <p><b>Ví đang sử dụng</b></p>
                            <select
                                value={account}
                                onChange={async e => {
                                    const addr = e.target.value;
                                    setNfts([]);
                                    setAccount(addr);
                                    setStatus("Đang chuyển tài khoản...");
                                    await initContract(provider, addr);
                                }}
                            >
                                {accounts.map(acc => (
                                    <option key={acc} value={acc}>
                                        {acc}
                                    </option>
                                ))}
                            </select>
                        </>
                    )}
                </div>

                {/* ===== MINT NFT ===== */}
                <div className="card">
                    <h2>Mint NFT mới</h2>

                    <div className="mint-layout">
                        {/* LEFT */}
                        <div className="mint-left">
                            <input
                                className="input"
                                placeholder="Tên NFT"
                                value={name}
                                onChange={e => setName(e.target.value)}
                            />

                            <div className="mint-actions">
                                {/* Input file ẩn */}
                                <input
                                    id="upload-image"
                                    type="file"
                                    accept="image/*"
                                    style={{ display: "none" }}
                                    onChange={handleFileChange}
                                />

                                {/* Nút chọn hình */}
                                <button
                                    type="button"
                                    className="btn-upload"
                                    onClick={() => document.getElementById("upload-image").click()}
                                    disabled={isMinting}
                                >
                                    Chọn hình
                                </button>

                                {/* Nút mint – ẨN NGAY SAU CLICK */}
                                <button
                                    type="button"
                                    className={`btn-mint ${!canMint ? "hidden-keep-space" : ""}`}
                                    onClick={mintNFT}
                                >
                                    Mint NFT
                                </button>
                            </div>

                        </div>

                        {/* RIGHT */}
                        <div className="mint-right">
                            {preview ? (
                                <img
                                    src={preview}
                                    alt="Xem trước NFT"
                                />
                            ) : (
                                <div className="preview-placeholder">
                                    Chưa có hình xem trước
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ===== STATUS ===== */}
            {status && <div className="status">{status}</div>}

            {/* ===== NFT LIST ===== */}
            <div className="card">
                <h2>Bộ sưu tập NFT</h2>

                {nfts.length === 0 ? (
                    <p style={{ color: "#666" }}>
                        Chưa có NFT nào trong ví này
                    </p>
                ) : (
                    <div className="nft-grid">
                        {nfts.map(nft => (
                            <div key={nft.id} className="nft-card">
                                <img src={nft.image} alt={nft.name} />
                                <p>{nft.name}</p>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

export default App;
