import { ethers } from 'ethers';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

declare global {
  interface Window {
    ethereum?: {
      isMetaMask: boolean;
      request: (args: { method: string; params?: any[] }) => Promise<any>;
      on: (event: string, callback: (params: any) => void) => void;
      removeListener: (event: string, callback: (params: any) => void) => void;
      networkVersion: string;
    };
  }
}

interface NetworkInfo {
  chainId: string;
  name: string;
}

export const useWallet = () => {
  const [isMetaMaskInstalled, setIsMetaMaskInstalled] = useState(false);
  const [account, setAccount] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [balance, setBalance] = useState<string>('0');
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  const accountRef = useRef<string | null>(null);
  accountRef.current = account;

  const userDisconnectedRef = useRef(false);

  const getNetworkInfo = async (chainId: string): Promise<NetworkInfo> => {
    const networks: { [key: string]: string } = {
      '1': 'Ethereum Mainnet',
      '5': 'Goerli Testnet',
      '11155111': 'Sepolia Testnet',
      '137': 'Polygon Mainnet',
      '80001': 'Mumbai Testnet',
    };
    return {
      chainId,
      name: networks[chainId] || `Chain ID: ${chainId}`,
    };
  };

  const getProvider = () =>
    new ethers.providers.Web3Provider(window.ethereum as ethers.providers.ExternalProvider);

  const updateBalance = async (address: string) => {
    if (!window.ethereum) return;
    try {
      const provider = getProvider();
      const raw = await provider.getBalance(address);
      setBalance(parseFloat(ethers.utils.formatEther(raw)).toFixed(4));
    } catch (err) {
      console.error('Error fetching balance:', err);
    }
  };

  const updateNetwork = async () => {
    if (!window.ethereum) return;
    try {
      const provider = getProvider();
      const { chainId } = await provider.getNetwork();
      const networkInfo = await getNetworkInfo(chainId.toString());
      setNetwork(networkInfo);
    } catch (err) {
      console.error('Error fetching network:', err);
    }
  };

  useEffect(() => {
    setIsMetaMaskInstalled(!!window.ethereum?.isMetaMask);

    const checkConnection = async () => {
      if (!window.ethereum || userDisconnectedRef.current) return;
      try {
        const accounts = await window.ethereum.request({ method: 'eth_accounts' });
        if (accounts.length > 0) {
          setAccount(accounts[0]);
          updateBalance(accounts[0]);
          updateNetwork();
        }
      } catch (err) {
        console.error('Error checking connection:', err);
      }
    };

    checkConnection();

    const handleAccountsChanged = (accounts: string[]) => {
      if (accounts.length === 0) {
        setAccount(null);
        setBalance('0');
        setNetwork(null);
      } else {
        userDisconnectedRef.current = false;
        setAccount(accounts[0]);
        updateBalance(accounts[0]);
      }
    };

    const handleChainChanged = () => {
      if (accountRef.current) {
        updateBalance(accountRef.current);
        updateNetwork();
      }
    };

    if (window.ethereum) {
      window.ethereum.on('accountsChanged', handleAccountsChanged);
      window.ethereum.on('chainChanged', handleChainChanged);
    }

    return () => {
      if (window.ethereum) {
        window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
        window.ethereum.removeListener('chainChanged', handleChainChanged);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const connectWallet = async () => {
    if (!window.ethereum) {
      toast.error('MetaMask not detected', {
        description: 'Install the MetaMask extension to connect your wallet.',
        action: {
          label: 'Install',
          onClick: () => window.open('https://metamask.io/download/', '_blank'),
        },
        duration: 6000,
      });
      return;
    }
    userDisconnectedRef.current = false;
    setIsConnecting(true);
    setError(null);

    try {
      const accounts = await window.ethereum.request({
        method: 'eth_requestAccounts',
      });
      setAccount(accounts[0]);
      updateBalance(accounts[0]);
      updateNetwork();
      setIsOpen(true);
      toast.success('Wallet connected', {
        description: `${accounts[0].slice(0, 6)}...${accounts[0].slice(-4)}`,
        duration: 3000,
      });
    } catch (err: any) {
      // User rejected the MetaMask popup (code 4001)
      if (err?.code === 4001) {
        toast.warning('Connection cancelled', {
          description: 'You rejected the connection request.',
          duration: 3000,
        });
      } else {
        toast.error('Connection failed', {
          description: 'Could not connect to MetaMask. Please try again.',
          duration: 4000,
        });
      }
      setError('Failed to connect wallet');
    } finally {
      setIsConnecting(false);
    }
  };

  const disconnectWallet = async () => {
    userDisconnectedRef.current = true;
    setAccount(null);
    setBalance('0');
    setNetwork(null);
    setIsOpen(false);

    if (window.ethereum) {
      try {
        await window.ethereum.request({
          method: 'wallet_revokePermissions',
          params: [{ eth_accounts: {} }],
        });
      } catch (err) {
        console.warn('[useWallet] wallet_revokePermissions not supported:', err);
      }
    }

    toast.success('Wallet disconnected', {
      description: 'Your wallet has been disconnected.',
      duration: 3000,
    });
  };

  const toggleWalletMenu = () => {
    setIsOpen(!isOpen);
  };

  return {
    isMetaMaskInstalled,
    account,
    isConnecting,
    error,
    balance,
    network,
    isOpen,
    connectWallet,
    disconnectWallet,
    toggleWalletMenu,
  };
}; 
